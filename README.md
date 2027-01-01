# LocalSatur AI

<p align="center">
  <img src="media/logo.png" alt="LocalSatur AI" width="420">
</p>

LocalSatur AI is an AI-powered coding assistant that runs inside Visual Studio Code. It provides a workspace-aware conversation interface, streaming responses, Ask/Plan/Agent modes, tool execution, and resumable Agent work.

## Core capabilities

- Conversational chat in the VS Code activity bar.
- Live streaming responses and stop/cancel controls.
- **Ask** mode for explanations and direct questions.
- **Plan** mode for implementation planning and requirement analysis.
- **Agent** mode for workspace investigation, tool execution, code edits, validation, and resumable checkpoints.
- Workspace file context, file attachments, and workspace file selection.
- Workspace search and bounded file reading.
- Proposed file edits with review and approval.
- Terminal command execution under a command policy and optional workspace sandbox.
- Conversation management and persisted execution checkpoints.
- Provider/model selection and connection testing.
- Optional REA and PHP MCP integrations.

## Supported providers

Provider credentials are stored in VS Code `SecretStorage`. Provider endpoints and models are configurable from the provider settings interface.

### Native and OpenAI-compatible providers

- **Ollama** — local runtime at `http://localhost:11434` by default; API key is not required. Model discovery and model capabilities are read from Ollama.
- **OpenAI** — OpenAI API; default endpoint `https://api.openai.com/v1`; API key required.
- **Anthropic** — native Anthropic Messages API; default endpoint `https://api.anthropic.com`; API key required.
- **Google Gemini** — OpenAI-compatible endpoint; API key required.
- **DeepSeek** — OpenAI-compatible endpoint; API key required.
- **OpenRouter** — OpenAI-compatible gateway; API key required.
- **Requesty** — OpenAI-compatible gateway; API key required.
- **NVIDIA NIM** — OpenAI-compatible inference endpoint; API key required.
- **Groq** — OpenAI-compatible inference endpoint; API key required.
- **Together AI** — OpenAI-compatible inference endpoint; API key required.
- **Fireworks AI** — OpenAI-compatible inference endpoint; API key required.
- **Cerebras** — OpenAI-compatible inference endpoint; API key required.
- **SiliconFlow** — OpenAI-compatible inference endpoint; API key required.
- **Free.ai** — OpenAI-compatible inference endpoint; API key required.
- **LM Studio** — local OpenAI-compatible server, `http://localhost:1234/v1` by default; API key is normally optional.
- **vLLM** — self-hosted OpenAI-compatible server, `http://localhost:8000/v1` by default; API key is normally optional.
- **Custom OpenAI-Compatible API** — user-defined endpoint for compatible services or proxies.

The provider directory can test the configured connection and selected model. Available capabilities depend on the provider and model. Some remote providers may not support every tool, image, or streaming feature.

### OpenCode CLI

OpenCode is delegated as a command-line agent. It manages its own authentication and runs its own workspace tools. It does not consume extension-supplied MCP or PHP tools.

- Install the OpenCode CLI and ensure it is available on `PATH`, or set its executable path in settings.
- Configure a model in the LocalSatur provider interface.
- OpenCode runs its own agent loop rather than LocalSatur's tool orchestration.

## Installation

### VS Code Marketplace

1. Open VS Code Extensions.
2. Search for **LocalSatur AI**.
3. Install the extension published by **LocalSaturAI**.

You can also open the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=LocalSaturAI.localsatur-ai).

### VSIX

1. Download `localsatur-ai-0.1.1.vsix`.
2. In VS Code, open the Command Palette.
3. Run **Extensions: Install from VSIX...**.
4. Select the downloaded package.

### Start

1. Open the LocalSatur icon in the VS Code Activity Bar.
2. Open provider settings.
3. Select a provider and configure its endpoint/key if required.
4. Test the connection and select a model.
5. Start a conversation.

## Usage

### Ask mode

Use Ask for explanations, code review questions, diagnostics, and direct answers that do not require workspace changes.

### Plan mode

Use Plan to analyze requirements, propose an implementation sequence, identify affected files, and prepare a verification strategy.

### Agent mode

Use Agent for implementation tasks. The Agent investigates the workspace, calls tools, proposes or applies edits, and validates changes. It maintains a live plan and can create resumable checkpoints after limits or pauses.

Tool calls can require approval. Cancellation remains available while a provider or tool is running. In **Allow All** permission mode, configured tools run without individual prompts, subject to the separate terminal policy.

## Security and data handling

- API keys are stored in VS Code `SecretStorage`, not in source-controlled settings.
- Legacy plaintext provider key settings are only read as a migration fallback.
- Agent file and terminal operations use the permission policy.
- The terminal command allow-list and optional workspace sandbox restrict command execution.
- Destructive operations require confirmation in Manual or Assisted modes.
- API requests and model prompts are sent to the provider endpoint you select. Local providers can keep inference on your machine.
- Review provider privacy and retention policies before sending sensitive code to remote services.

## Requirements

- Visual Studio Code 1.90 or newer.
- Node.js for extension/runtime tooling and some integrations.
- An Ollama installation for local Ollama models.
- A provider API key for hosted providers that require authentication.
- OpenCode CLI only when using the delegated OpenCode provider.
- Optional REA integration requires a compatible Node.js runtime and npm.

## Troubleshooting

- **Provider unavailable:** verify the endpoint, network/proxy settings, API key, and model availability.
- **No Ollama models:** run `ollama list`, then start Ollama and pull a model.
- **OpenAI-compatible errors:** confirm the endpoint includes the correct base path, such as `/v1`.
- **Tool calls unavailable:** use Ollama or a compatible provider supporting tool/function calls; OpenCode runs independently.
- **Image support unavailable:** verify that the selected model declares vision support.
- **Approval prompts:** review the permission mode and terminal sandbox settings.
- **Iteration limit:** use Resume or adjust Agent iteration and continuation settings.
- **Build output missing:** run `npm run compile` before launching or packaging.

## Development validation

From the repository root:

```powershell
npm ci
npm run compile
npm run lint
npm test
npm run package
```

`npm run package` produces `localsatur-ai-0.1.1.vsix` and runs the TypeScript compilation first. The package entrypoint is `out/extension.js`.

## Links

- GitHub: https://github.com/SaturMK/LocalSatur-AI
- VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=LocalSaturAI.localsatur-ai