// stdout is the JSON-RPC channel: every log line goes to stderr, and optionally
// to the MCP client as a `notifications/message` once the server is connected.

export type LogLevel = 'info' | 'warning' | 'error';
export type LogSink = (level: LogLevel, text: string) => void;

let sink: LogSink | undefined;

/** Forwards every later log line to the MCP client. Wired in the composition root. */
export function attachMcpLogger(send: LogSink): void {
  sink = send;
}

function write(level: LogLevel, msg: string, data?: Record<string, unknown>): void {
  const text = data === undefined ? msg : `${msg} ${JSON.stringify(data)}`;
  console.error(`[devdigest-mcp] ${level}: ${text}`);
  try {
    sink?.(level, text);
  } catch {
    // A failing log forwarder must never break a tool call.
  }
}

export const log = {
  info: (msg: string, data?: Record<string, unknown>) => write('info', msg, data),
  warn: (msg: string, data?: Record<string, unknown>) => write('warning', msg, data),
  error: (msg: string, data?: Record<string, unknown>) => write('error', msg, data),
};
