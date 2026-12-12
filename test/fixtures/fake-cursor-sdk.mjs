/**
 * Fake @cursor/sdk used by sidecar tests. The sidecar child loads this module
 * (via OPENCODE_CURSOR_SDK_PATH) instead of the real SDK so client<->child
 * behavior can be verified end-to-end without network or credentials.
 *
 * Message-text driven behaviors:
 *   "busy"      -> send() rejects with AgentBusyError unless local.force is set
 *   "rich"      -> send() rejects with an error carrying status/code/isRetryable/helpUrl
 *   "hang"      -> run.wait() never resolves (until cancel(), which resolves cancelled)
 *   "run-error" -> run.wait() resolves with { status: "error", error: { message, code } }
 *   other       -> emits one text-delta "echo:<text>" update, wait() -> done:<text>
 *
 * `options.emitRulesLog` -> Agent.create/resume writes the same rules/skills
 * "load completed" lines the real @cursor/sdk writes to console.log (see
 * src/sidecar/agent-host.mjs / src/provider/cursor-log-intercept.ts), plus
 * one unrelated console.log line, to verify the sidecar's log interception
 * forwards only the recognized lines and passes everything else through.
 *
 * `options.emitShellParserWarn` -> Agent.create/resume writes the shell-parser
 * "tree-sitter natives unavailable" diagnostic to console.warn, as the real
 * @cursor/sdk does on first shell parse, plus one unrelated console.warn.
 *
 * `options.emitSlowCacheWarn` -> Agent.create/resume writes the
 * computeGlobalCache "slow" diagnostic to console.warn, as the real
 * @cursor/sdk does on slow global-cache rebuilds, plus one unrelated
 * console.warn.
 */

function makeAgent(agentId, options) {
  if (options?.emitRulesLog) {
    console.log(
      "16:05:53.036 INFO  LocalCursorRulesService load completed meta={durationMs: 89, ruleCount: 1}",
    );
    console.log(
      "16:05:53.036 INFO  AgentSkillsCursorRulesService load completed meta={durationMs: 86, ruleCount: 18, skillCount: 18}",
    );
    console.log("some unrelated cursor sdk output");
  }
  if (options?.emitShellParserWarn) {
    console.warn(
      "shell-parser: tree-sitter natives are unavailable in this artifact; shell command analysis degrades to parsingFailed",
    );
    console.warn("some unrelated cursor sdk warning");
  }
  if (options?.emitSlowCacheWarn) {
    console.warn(
      "113:26:23.106 WARN computeGlobalCache: slow ctx-LocalRequestContextExecutor. rebuildGlobalCache/LocalRequestContextExecutor.computeGlobalCache meta=/totalMs: 1312, cloudRule: 0, codebaseRef: 0, subagents: 416, cursorRules: 1311, ruleCount: 701",
    );
    console.warn("some unrelated slow-cache warning");
  }
  return {
    agentId,
    model: options?.model,
    send: async (message, sendOptions) => {
      const text = typeof message?.text === "string" ? message.text : "";
      if (text === "busy" && !sendOptions?.local?.force) {
        const err = new Error("agent is busy");
        err.name = "AgentBusyError";
        throw err;
      }
      if (text === "rich") {
        const err = new Error("rate limited");
        err.name = "RateLimitError";
        err.status = 429;
        err.code = "rate_limited";
        err.isRetryable = true;
        err.helpUrl = "https://example.com/rate-limits";
        throw err;
      }
      sendOptions?.onDelta?.({
        update: { type: "text-delta", text: `echo:${text}` },
      });
      if (text === "hang") {
        let resolveWait;
        const waited = new Promise((resolve) => {
          resolveWait = resolve;
        });
        return {
          wait: () => waited,
          cancel: () => {
            resolveWait({ status: "cancelled" });
          },
        };
      }
      if (text === "run-error") {
        return {
          wait: async () => ({
            status: "error",
            error: { message: "usage limit reached", code: "resource_exhausted" },
          }),
          cancel: () => {},
        };
      }
      return {
        wait: async () => ({ status: "finished", result: `done:${text}` }),
        cancel: () => {},
      };
    },
    close: () => {},
  };
}

export const Agent = {
  create: async (options) => makeAgent("agent-created", options),
  resume: async (agentId, options) => {
    if (agentId === "missing") {
      const err = new Error(`agent ${agentId} not found`);
      err.name = "AgentNotFoundError";
      throw err;
    }
    return makeAgent(agentId, options);
  },
};
