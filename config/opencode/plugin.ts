import { Plugin } from "@opencode/plugin";

const string = { type: "string" };
const names = { type: "array", items: string };
const candidate = {
  type: "object",
  additionalProperties: false,
  required: ["name", "materials", "steps"],
  properties: {
    name: string,
    materials: names,
    steps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "materialNames"],
        properties: { text: string, materialNames: names },
      },
    },
  },
};
const definitions = [
  {
    name: "check_duplicate",
    description: "查验候选是否与已收录任务或本批草稿重复。",
    properties: {
      candidate,
      acceptedInTurn: { type: "array", maxItems: 19, items: candidate },
    },
    required: ["candidate", "acceptedInTurn"],
  },
  {
    name: "check_negative_reason",
    description: "查验候选是否适用历史人工拒绝的原始原因。",
    properties: { candidate },
    required: ["candidate"],
  },
  {
    name: "search_material",
    description: "检索物料主名与别名。",
    properties: { name: string },
    required: ["name"],
  },
];
export default Plugin.define({
  id: "collection-center",
  async setup(ctx) {
    const secret = process.env.OPENCODE_TOOL_SECRET;
    if (!secret) throw new Error("OPENCODE_TOOL_SECRET is required");
    const port = Number(process.env.OPENCODE_TOOL_PORT ?? 4097);
    const deny = { action: "*", resource: "*", effect: "deny" as const };
    await ctx.agent.transform((editor) => {
      editor.update("collection-generate", (agent) => {
        agent.description = "生成结构化机器人遥操作任务";
        agent.system =
          "按用户提供的系统任务规范生成 JSON，只使用三个 Collection Center 业务工具。";
        agent.mode = "primary";
        agent.permissions = [
          deny,
          ...definitions.map((item) => ({
            action: item.name,
            resource: "*",
            effect: "allow" as const,
          })),
        ];
      });
      editor.update("collection-rules", (agent) => {
        agent.description = "基于人工拒绝证据更新分类规则";
        agent.system = "根据人工拒绝证据生成规则 JSON，不调用工具。";
        agent.mode = "primary";
        agent.permissions = [deny];
      });
    });
    await ctx.tool.transform((editor) => {
      for (const definition of definitions) {
        editor.add({
          name: definition.name,
          description: definition.description,
          options: { permission: definition.name },
          input: {
            type: "object",
            additionalProperties: false,
            properties: definition.properties,
            required: definition.required,
          },
          async execute(input, tool) {
            try {
              const response = await fetch(
                "http://127.0.0.1:" + port + "/" + definition.name,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + secret,
                  },
                  body: JSON.stringify({
                    sessionId: tool.sessionID,
                    callId: tool.id,
                    input,
                  }),
                  signal: AbortSignal.any([
                    tool.signal,
                    AbortSignal.timeout(40_000),
                  ]),
                },
              );
              if (!response.ok) throw new Error();
              return { content: await response.text() };
            } catch {
              return {
                content: JSON.stringify({
                  verdict: "unavailable",
                  basis: "TOOL_UNAVAILABLE",
                }),
              };
            }
          },
        });
      }
    });
  },
});
