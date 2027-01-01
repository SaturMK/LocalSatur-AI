# Change Log

## [0.1.1] - 2027-01-02

### Fixed

- Moved LocalSatur AI's Chat view from the Activity Bar to the VS Code Secondary Side Bar, alongside Copilot Chat.
- Fixed clean-install activation failure caused by an unbundled `undici` dependency in the VSIX.
- Bundled the production extension entrypoint into `out/extension.js` so marketplace installs do not depend on workspace `node_modules`.
- Restored production command registration for New Conversation, Stop Generation, Open Settings, and chat submission.
- Registered core commands at the start of extension activation so UI controls and Command Palette commands are available after startup failures or window reloads.
- Added a direct webview command bridge for `localsatur.chat:send`.
- Added provider methods for New Conversation and Stop Generation that cancel or clear the live chat safely.
- Updated VS Code activation events so view and command activation both initialize the production extension entrypoint.

### Improved

- Added activation, command-registration, and Webview command-path coverage to the extension test suite.
- Clarified package and webview validation steps in the README.

## [0.1.0] - 2027-01-01

### Added

- VS Code activity-bar chat interface for LocalSatur AI.
- Live conversational streaming and stop/cancel controls.
- Ask, Plan, and Agent modes.
- Ollama and OpenAI-compatible provider support.
- Provider support for OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Requesty, NVIDIA NIM, Groq, Together AI, Fireworks AI, Cerebras, SiliconFlow, Free.ai, LM Studio, vLLM, custom endpoints, and OpenCode CLI.
- Provider model discovery, model selection, connection testing, and endpoint configuration.
- Workspace-aware context, file selection, file attachments, search, symbol lookup, and bounded file reads.
- Agent tools for code investigation, file edit proposals, command execution, task planning, and validation.
- Live task plans, execution checkpoints, Pause/Resume, and automatic continuation.
- File edit approval, review, and application flows.
- Manual, Assisted, and Allow All Agent permission modes.
- Terminal command policy and optional workspace sandboxing.
- OpenCode delegated CLI agent support.
- Optional Reverse Engineer Anything (REA) MCP integration.
- Conversation management and workspace activity logging.

### Improved

- Iteration and context management for longer Agent runs.
- Duplicate tool-call detection and caching for repeated investigations.
- Graceful iteration-limit reporting and resumable execution state.
- Provider registry refresh when credentials or endpoints change.
- Workspace search with source-first scoping and generated-directory exclusions.
- Repository tooling now includes declared linting, VSIX packaging, test-host, TypeScript, and esbuild dependencies.

### Fixed

- Provider and chat state synchronization during configuration changes.
- Cancellation and disposal of active Agent runs and pending approvals.
- Unverified build/test claims in final Agent responses.
- Pending edit proposals and their resumable approval state.
- Webview messaging failures affecting active runs.

### Security

- API keys use VS Code `SecretStorage`.
- Legacy plaintext API-key settings are migration fallbacks only.
- Permission checks are enforced in the extension host.
- Sensitive files receive elevated permission risk.
- Terminal sandboxing prevents commands and paths outside the workspace when enabled.