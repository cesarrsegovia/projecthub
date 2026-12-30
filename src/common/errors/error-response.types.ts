export interface ValidationFieldError {
  field: string;
  constraints: string[];
}

export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: ValidationFieldError[];
  requestId: string;
}
