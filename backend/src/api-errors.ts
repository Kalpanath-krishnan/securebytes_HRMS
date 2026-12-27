import { ArgumentsHost, BadRequestException, Catch, HttpException } from '@nestjs/common';
import type { ExceptionFilter, ValidationError } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { ApiError, LeaveErrorCode, ValidationFieldError } from '../../shared/api-contracts';

const messages: Partial<Record<number, Pick<ApiError, 'code' | 'message'>>> = {
  400: { code: 'BAD_REQUEST', message: 'Request rejected' },
  401: { code: 'UNAUTHENTICATED', message: 'Authentication failed' },
  403: { code: 'FORBIDDEN', message: 'Access denied' },
  404: { code: 'NOT_FOUND', message: 'Resource not found' },
  409: { code: 'CONFLICT', message: 'Request conflicts with the current state' },
};

export class InvalidInput extends BadRequestException {
  readonly details: ValidationFieldError[];

  constructor(errors: ValidationError[]) {
    super();
    // Report only validated top-level fields. Do not echo unknown properties,
    // nested input-defined keys, submitted values or validator message strings.
    this.details = errors.filter(error =>
      error.constraints && !Object.hasOwn(error.constraints, 'whitelistValidation')
    ).map(error => ({ field: error.property, message: 'Invalid value' }));
  }
}

const leaveFailures: Record<LeaveErrorCode, { status: number; message: string }> = {
  LEAVE_INELIGIBLE: { status: 400, message: 'The requested dates or portion are not eligible under this leave policy' },
  LEAVE_OVERLAP: { status: 409, message: 'This request overlaps existing approved or pending leave' },
  LEAVE_INSUFFICIENT_BALANCE: { status: 409, message: 'The available leave balance is insufficient' },
  LEAVE_APPROVER_UNAVAILABLE: { status: 409, message: 'There is no eligible Manager to review this request' },
};

export class LeaveFailure extends HttpException {
  readonly safeMessage: string;
  constructor(readonly code: LeaveErrorCode) {
    const { status, message } = leaveFailures[code];
    super(message, status);
    this.safeMessage = message;
  }
}

@Catch()
export class SafeErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    if (response.headersSent) {
      response.end();
      return;
    }
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const requestId = String(response.getHeader('X-Request-ID') ?? randomUUID());
    const body: ApiError = {
      status, requestId,
      ...(status >= 500 ? { code: 'INTERNAL_ERROR', message: 'Service unavailable' }
        : messages[status] ?? { code: 'REQUEST_FAILED', message: 'Request rejected' }),
    };
    if (error instanceof LeaveFailure) {
      body.code = error.code;
      body.message = error.safeMessage;
    }
    if (error instanceof InvalidInput) {
      body.code = 'VALIDATION_ERROR';
      body.message = 'Check the submitted fields';
      if (error.details.length) body.details = error.details;
    }
    response.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Request-ID': requestId,
    });
    response.end(JSON.stringify(body));
  }
}
