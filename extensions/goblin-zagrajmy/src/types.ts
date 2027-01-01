export type JsonSchema = {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  [key: string]: unknown;
};

export type McpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema: JsonSchema;
};

export type McpContentBlock = {
  type: string;
  text?: string;
  [key: string]: unknown;
};

export type McpToolCallResult = {
  content: McpContentBlock[];
  isError?: boolean;
};

export type JsonRpcResponse<T> =
  | { jsonrpc: "2.0"; id: number; result: T }
  | { jsonrpc: "2.0"; id: number; error: { code: number; message: string } };
