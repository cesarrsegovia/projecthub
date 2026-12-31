import { once } from 'node:events';
import {
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from 'node:net';

export interface LocalTcpServer {
  port: number;
  close: () => Promise<void>;
}

export async function startTcpServer(
  onConnection: (socket: Socket) => void,
): Promise<LocalTcpServer> {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
    });
    onConnection(socket);
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    port,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      if (server.listening) {
        const closed = once(server, 'close');
        server.close();
        await closed;
      }
    },
  };
}

/** Greets and then passes each command, without its line break. */
export function startSmtpServer(
  onCommand: (command: string, socket: Socket) => void,
): Promise<LocalTcpServer> {
  return startTcpServer((socket) => {
    socket.write('220 localhost ESMTP\r\n');
    let buffered = '';
    socket.on('data', (chunk) => {
      buffered += chunk.toString('utf8');
      const commands = buffered.split('\r\n');
      buffered = commands.pop() ?? '';
      for (const command of commands) {
        onCommand(command, socket);
      }
    });
  });
}

export async function reserveClosedPort(): Promise<number> {
  const server = await startTcpServer(() => undefined);
  const { port } = server;
  await server.close();
  return port;
}
