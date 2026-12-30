import { once } from 'node:events';
import {
  connect,
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from 'node:net';

interface Link {
  downstream: Socket;
  upstream: Socket;
  frozen: boolean;
}

// ReadyForQuery, idle: PostgreSQL sends it once the login has finished.
const READY_FOR_QUERY = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);

/**
 * Sits between the application and PostgreSQL so that a test can take the
 * database down without affecting the container shared by the whole run.
 */
export class DatabaseProxy {
  private readonly links = new Set<Link>();
  private server: Server | undefined;
  private port = 0;
  private freezeNew = false;
  private freezeOnceReady = false;

  constructor(private readonly targetUrl: string) {}

  get url(): string {
    const url = new URL(this.targetUrl);
    url.hostname = '127.0.0.1';
    url.port = String(this.port);
    return url.href;
  }

  /** Connections that the application has not closed yet. */
  get openConnections(): number {
    return this.links.size;
  }

  async start(): Promise<void> {
    const target = new URL(this.targetUrl);
    this.server = createServer((downstream) => {
      const upstream = connect(Number(target.port), target.hostname);
      this.join({ downstream, upstream, frozen: this.freezeNew });
    });
    this.server.listen(this.port, '127.0.0.1');
    await once(this.server, 'listening');
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** Silent cut of the open connections. The new ones work. */
  freezeCurrent(): void {
    for (const link of this.links) {
      link.frozen = true;
    }
  }

  /** Keeps accepting connections but never answers. */
  freeze(): void {
    this.freezeNew = true;
    this.freezeCurrent();
  }

  /** Lets every connection log in and then stops answering it. */
  freezeAfterLogin(): void {
    this.freezeOnceReady = true;
  }

  async stop(): Promise<void> {
    if (this.server?.listening !== true) {
      return;
    }
    const closed = once(this.server, 'close');
    this.server.close();
    for (const { downstream } of this.links) {
      downstream.destroy();
    }
    await closed;
  }

  private join(link: Link): void {
    const { downstream, upstream } = link;
    this.links.add(link);
    downstream.on('data', (chunk) => {
      if (!link.frozen) {
        upstream.write(chunk);
      }
    });
    upstream.on('data', (chunk: Buffer) => {
      if (!link.frozen) {
        downstream.write(chunk);
        link.frozen = this.freezeOnceReady && chunk.includes(READY_FOR_QUERY);
      }
    });
    downstream.on('error', () => upstream.destroy());
    upstream.on('error', () => downstream.destroy());
    downstream.on('close', () => {
      this.links.delete(link);
      upstream.destroy();
    });
    upstream.on('close', () => downstream.destroy());
  }
}
