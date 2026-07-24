export type ToolDef = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: unknown) => Promise<unknown>;
};

export function defineTool(def: ToolDef): ToolDef {
  return def;
}
