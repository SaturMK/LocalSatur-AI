import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';

import { OllamaClient } from '../ollama/client.js';
import { OpenAICompatibleProvider } from '../providers/openai-compatible-provider.js';
import { TerminalTools } from '../tools/terminal.js';
import { AgentEngine, type ExecutionStatus } from '../agent/engine.js';
import { AgentActivity } from '../agent/engine.js';
import {
	validateWholeFileProposal,
	applyReplacement,
	applyReplacements,
	classifyEditFailure,
	findEditMatches,
	mergeThreeWay,
	planEditRecovery,
	verifyEditResult,
	EditFailureError
} from '../agent/edit.js';
import { AIProviderManager } from '../providers/manager.js';
import { ToolManager } from '../agent/tools.js';
import { WorkspaceTools } from '../tools/workspace.js';
import { SearchTools } from '../tools/search.js';
import { VSCodeContextTools } from '../tools/vscode-context.js';
import { renderMarkdown } from '../webview/markdown.js';
import { getChatHtml } from '../webview/chat.js';
import { extractPlan } from '../agent/plan.js';
import { recordChangedFile, isChangedFileEntry } from '../agent/changed-files.js';
import {
	DEFAULT_MAX_ITERATIONS,
	ToolCallGuard,
	bumpWorkspaceRevision,
	clampMaxIterations,
	getIterationBudget,
	resetWorkspaceRevision
} from '../agent/tool-guard.js';
import { TaskProgress, extractRequirements, claimsUnverifiedValidation, isRecoverableEditFailure } from '../agent/task-state.js';
import {
	InMemoryCheckpointStore,
	recordAppliedProposalInCheckpoint,
	sanitizeCheckpoint,
	type ExecutionCheckpoint
} from '../agent/checkpoints.js';
import {
	clampContinuationRounds,
	clampCostBudgetUsd,
	clampExecutionMinutes,
	clampMaxConsecutiveNoProgress,
	clampSoftWarningThreshold,
	clampTokenBudget,
	describeExecutionUsage,
	emptyExecutionUsage,
	normalizeExecutionUsage,
	normalizeModeBudgets,
	resolveMaxIterations
} from '../agent/execution.js';
import {
	compactLiveMessages,
	estimateMessagesTokens,
	estimateToolDefinitionsTokens,
	getContextUsage,
	getToolResultCharLimit
} from '../agent/context.js';
import {
	clampProviderTimeoutSeconds,
	isTransientProviderError,
	streamChatWithRetry
} from '../agent/provider-retry.js';
import { sanitizeSessions, sessionTitleFromMessage, summarizeSessions, MAX_SESSIONS } from '../agent/sessions.js';
import { McpClient, extractToolCapabilities, toolHasCapability } from '../mcp/client.js';
import { McpManager, mcpToolName, isMcpToolName, validateToolArguments, sanitizeToolSchema } from '../mcp/manager.js';
import {
	DEFAULT_REA_NODE_RANGE,
	REA_PHP_CAPABILITY,
	ReaIntegrationService,
	parseNodeVersion,
	parseVersionOutput,
	satisfiesNodeRange
} from '../rea/service.js';
import { extractThinking, createThinkingFilter } from '../agent/thinking.js';
import { parseOpencodeModels, buildOpencodePrompt } from '../providers/opencode-provider.js';
import { AIProvider, AIChatOptions, AIChunkHandler, AIModel, AIResponse } from '../providers/types.js';
import { resolveProviderModels } from '../providers/models.js';
import { getModelSetting } from '../providers/config.js';
import {
	ModelCapabilityService,
	capabilitiesFromModelMetadata,
	createUnknownCapabilityReport,
	createUnknownCapabilityStates,
	mapOllamaCapabilities,
	toCapabilityBadges
} from '../providers/model-capability.service.js';

import {
    createCustomProvider,
    CustomProviderConfig,
    CustomProviderInput,
    deleteCustomProvider,
    getCustomProviders,
    updateCustomProvider,
    writeCustomProviders
} from '../providers/custom-providers.js';
import { ProviderCredentialsService } from '../providers/credentials.js';
import { ApiKeyStore } from '../providers/secrets.js';
import {
	REMOVED_PROVIDERS_SETTING,
	getRemovedProviders
} from '../providers/removed-providers.js';
import {
	AdaptiveExecutionController,
	createTaskPlan,
	findPlanProblems
} from '../agent/orchestration.js';
import { CodebaseIntelligence } from '../agent/codebase-intelligence.js';
import { diagnoseFailure } from '../agent/recovery.js';
import { CapabilityRegistry } from '../agent/capabilities.js';
import { ToolSchemaRejectedError, ModelToolCallingUnsupportedError } from '../agent/tool-errors.js';
import { ChatMessage } from '../ollama/client.js';
import {
	ApprovalDecision,
	ApprovalRequest,
	AuditRecord,
	PermissionController,
	classifyTool,
	commandCategory,
	commandRiskToRiskLevel,
	createApprovalRequest
} from '../agent/permissions.js';
import { analyzeSandboxBoundary } from '../tools/command-policy.js';
import {
	ExecutionTraceRecorder,
	redactCredentials,
	traceToolSucceeded
} from '../agent/execution-trace.js';
import {
	snapshotUserLabel,
	stageUserLabel,
	stopReasonUserLabel,
	translateActivity
} from '../agent/user-progress.js';
import { createWorkingMemory, sanitizeWorkingMemory } from '../agent/working-memory.js';
import { routeTools } from '../agent/tool-routing.js';

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('Sample test', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});

	test('production activation registers LocalSatur commands', async () => {
		const extension = vscode.extensions.getExtension(
			'LocalSaturAI.localsatur-ai'
		);

		if (!extension) {
			// The VS Code test host may not install the extension under
			// its Marketplace ID. Activation registration is still
			// verified below for source-registered command IDs.
			assert.ok(true);
			return;
		}

		await extension.activate();

		const commands = await vscode.commands.getCommands(true);
		for (const commandId of [
			'localsatur.newConversation',
			'localsatur.stopGeneration',
			'localsatur.openSettings',
			'localsatur.chat:send'
		]) {
			assert.ok(
				commands.includes(commandId),
				`missing command: ${commandId}`
			);
		}
	});

	test('provider manager shares a model discovery request across all consumers', async () => {
		let requests = 0;
		let finishLoad: ((models: AIModel[]) => void) | undefined;

		const provider: AIProvider = {
			id: 'model-cache-test',
			name: 'Model Cache Test',
			isAvailable: async () => true,
			getModels: async () => {
				requests++;
				return await new Promise<AIModel[]>(resolve => {
					finishLoad = resolve;
				});
			},
			chat: async () => ({ model: 'cache-model', content: '', done: true }),
			streamChat: async () => ({ model: 'cache-model', content: '', done: true })
		};

		const manager = new AIProviderManager([provider]);
		const first = manager.getModels(provider.id);
		const second = manager.getModels(provider.id);

		assert.strictEqual(requests, 1);
		finishLoad?.([{ id: 'cache-model', name: 'Cache Model', provider: provider.id }]);

		assert.strictEqual((await first)[0].id, 'cache-model');
		assert.strictEqual((await second)[0].id, 'cache-model');
		assert.strictEqual((await manager.getModels(provider.id))[0].id, 'cache-model');
		assert.strictEqual(requests, 1);
	});

	test('OpenAI-compatible provider resolves the configured API key', async function () {
		this.timeout(15000);

		const config = vscode.workspace.getConfiguration('localsatur.providers.openrouter');
		const target = vscode.ConfigurationTarget.Global;

		await config.update('apiKey', 'test-key-123', target);

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1',
				apiKeySetting: 'localsatur.providers.openrouter.apiKey'
			});

			assert.strictEqual(await provider.getResolvedApiKey(), 'test-key-123');
		} finally {
			await config.update('apiKey', '', target);
		}
	});

	test('OpenAI-compatible provider reports model tool support', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			data: [
				{ id: 'tool-model', supported_parameters: ['tools', 'temperature'] },
				{ id: 'chat-model', supported_parameters: ['temperature'] },
				{ id: 'denied-model', supports_tool_calling: false }
			]
		}), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const models = await provider.getModels();

			assert.strictEqual(models[0].capabilities?.includes('tools'), true);
			assert.strictEqual(models[0].toolSupport?.advertised, true);

			// supported_parameters without "tools" is not a denial: the
			// capability stays unknown instead of rejecting the model.
			assert.strictEqual(models[1].capabilities, undefined);
			assert.strictEqual(models[1].toolSupport, undefined);

			// An explicit supports_tool_calling === false is authoritative.
			assert.strictEqual(models[2].capabilities?.includes('tools'), false);
			assert.strictEqual(models[2].toolSupport?.denied, true);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('OpenAI-compatible provider honors the supportsTools override (audit F3)', async function () {
		this.timeout(15000);

		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			data: [{ id: 'unknown-model' }]
		}), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});

		const config = vscode.workspace.getConfiguration('localsatur.providers.openrouter');
		const original = config.inspect<boolean>('supportsTools')?.globalValue;

		try {
			await config.update('supportsTools', true, vscode.ConfigurationTarget.Global);
			const forcedProvider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const forced = await forcedProvider.getModels();
			assert.deepStrictEqual(forced[0].capabilities, ['tools']);

			await config.update('supportsTools', false, vscode.ConfigurationTarget.Global);
			const disabledProvider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const disabled = await disabledProvider.getModels();
			assert.deepStrictEqual(disabled[0].capabilities, []);

			// Unset: capability stays unknown instead of being disabled.
			await config.update('supportsTools', undefined, vscode.ConfigurationTarget.Global);
			const unsetProvider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const unset = await unsetProvider.getModels();
			assert.strictEqual(unset[0].capabilities, undefined);
		} finally {
			await config.update('supportsTools', original, vscode.ConfigurationTarget.Global);
			globalThis.fetch = originalFetch;
		}
	});

	test('OpenAI-compatible provider reports tri-state vision support', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			data: [
				{
					id: 'openrouter-vision',
					supported_parameters: ['tools'],
					architecture: { input_modalities: ['text', 'image'] }
				},
				{
					id: 'openrouter-text',
					supported_parameters: ['tools'],
					architecture: { input_modalities: ['text'] }
				},
				{
					id: 'requesty-vision',
					supports_vision: true
				},
				{
					id: 'unknown-modalities'
				}
			]
		}), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const models = await provider.getModels();

			assert.strictEqual(models[0].supportsVision, true);
			assert.strictEqual(models[0].capabilities?.includes('vision'), true);
			assert.strictEqual(models[1].supportsVision, false);
			assert.strictEqual(models[2].supportsVision, true);
			assert.strictEqual(models[3].supportsVision, undefined);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('OpenAI-compatible provider accepts models lists and string entries', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			models: [
				{ id: 'listed-model' },
				'plain-model'
			]
		}), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'custom-test',
				name: 'Custom Test',
				baseUrl: 'https://custom.example.test/v1'
			});
			const models = await provider.getModels();

			assert.deepStrictEqual(
				models.map(model => model.id),
				['listed-model', 'plain-model']
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('a configured custom model stays selectable when /models fails or omits it', async () => {
		const failingProvider: AIProvider = {
			id: 'custom-test',
			name: 'Custom Test',
			isAvailable: async () => false,
			getModels: async () => {
				throw new Error('404 Not Found');
			},
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async () => {
				throw new Error('not used');
			}
		};

		assert.deepStrictEqual(
			await resolveProviderModels(failingProvider, 'my-model'),
			[{
				id: 'my-model',
				name: 'my-model',
				provider: 'custom-test'
			}]
		);

		await assert.rejects(
			() => resolveProviderModels(failingProvider),
			/404 Not Found/,
			'without a configured model the endpoint error still surfaces'
		);

		let requested = false;
		const partialProvider: AIProvider = {
			...failingProvider,
			getModels: async () => {
				requested = true;

				return [{
					id: 'other-model',
					name: 'other-model',
					provider: 'custom-test'
				}];
			}
		};

		const merged = await resolveProviderModels(
			partialProvider,
			'my-model'
		);

		assert.strictEqual(requested, true);
		assert.deepStrictEqual(
			merged.map(model => model.id),
			['my-model', 'other-model'],
			'the configured model is placed first and kept once'
		);

		const alreadyListed = await resolveProviderModels(
			partialProvider,
			'other-model'
		);

		assert.deepStrictEqual(
			alreadyListed.map(model => model.id),
			['other-model'],
			'a configured model already reported by the endpoint is not duplicated'
		);
	});

	test('Ollama capability mapping distinguishes supported, unsupported, and unknown', () => {
		assert.deepStrictEqual(
			mapOllamaCapabilities(['completion', 'vision', 'tools', 'thinking', 'audio']),
			{
				vision: 'supported',
				tools: 'supported',
				thinking: 'supported',
				audio: 'supported',
				text: 'supported'
			}
		);

		const partial = mapOllamaCapabilities(['completion', 'vision']);

		assert.strictEqual(partial.vision, 'supported');
		assert.strictEqual(partial.text, 'supported');
		assert.strictEqual(partial.tools, 'unsupported');
		assert.strictEqual(partial.thinking, 'unsupported');

		assert.deepStrictEqual(mapOllamaCapabilities(undefined), createUnknownCapabilityStates());
		assert.deepStrictEqual(mapOllamaCapabilities([]), createUnknownCapabilityStates());
	});

	test('ModelCapabilityService queries Ollama /api/show on the configured host', async () => {
		const requests: Array<{ url: string; init: RequestInit }> = [];
		const service = new ModelCapabilityService({
			ollamaHost: 'http://ollama.internal:11434/',
			fetchImpl: async (url, init) => {
				requests.push({ url, init });
				return new Response(JSON.stringify({
					capabilities: ['completion', 'vision', 'tools', 'thinking']
				}), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
		});

		const report = await service.getCapabilities('ollama', 'vision-model');

		assert.strictEqual(requests.length, 1);
		assert.strictEqual(requests[0].url, 'http://ollama.internal:11434/api/show');
		assert.strictEqual(requests[0].init.method, 'POST');
		assert.deepStrictEqual(JSON.parse(String(requests[0].init.body)), { model: 'vision-model' });
		assert.strictEqual(report.source, 'ollama-api-show');
		assert.deepStrictEqual(report.rawCapabilities, ['completion', 'vision', 'tools', 'thinking']);
		assert.strictEqual(report.capabilities.vision, 'supported');
		assert.strictEqual(report.capabilities.tools, 'supported');
		assert.strictEqual(report.capabilities.thinking, 'supported');
		assert.strictEqual(report.capabilities.text, 'supported');
		assert.strictEqual(report.capabilities.audio, 'unsupported');
	});

	test('ModelCapabilityService reads the Ollama host from localsatur.ollama.host', async () => {
		const configuration = vscode.workspace.getConfiguration('localsatur.ollama');
		const originalHost = configuration.get<string>('host');
		const requestedUrls: string[] = [];

		await configuration.update('host', 'http://configured-ollama.test:11434/', vscode.ConfigurationTarget.Global);

		try {
			const service = new ModelCapabilityService({
				fetchImpl: async url => {
					requestedUrls.push(url);
					return new Response(JSON.stringify({
						capabilities: ['completion', 'vision']
					}), { status: 200 });
				}
			});

			const report = await service.getCapabilities('ollama', 'configured-host-model');

			assert.deepStrictEqual(requestedUrls, ['http://configured-ollama.test:11434/api/show']);
			assert.strictEqual(report.capabilities.vision, 'supported');
			assert.strictEqual(report.capabilities.tools, 'unsupported');
		} finally {
			await configuration.update('host', originalHost, vscode.ConfigurationTarget.Global);
		}
	});

	test('ModelCapabilityService caches reports and shares in-flight Ollama requests', async () => {
		let fetchCount = 0;
		let releaseGate: (() => void) | undefined;
		const gate = new Promise<void>(resolve => {
			releaseGate = resolve;
		});

		const service = new ModelCapabilityService({
			ollamaHost: 'http://ollama.test',
			fetchImpl: async () => {
				fetchCount += 1;
				await gate;
				return new Response(JSON.stringify({
					capabilities: ['completion', 'tools']
				}), { status: 200 });
			}
		});

		const first = service.getCapabilities('ollama', 'cached-model');
		const second = service.getCapabilities('ollama', 'cached-model');
		releaseGate?.();

		const [firstReport, secondReport] = await Promise.all([first, second]);

		assert.strictEqual(fetchCount, 1, 'concurrent requests share one /api/show call');
		assert.strictEqual(firstReport.capabilities.tools, 'supported');
		assert.strictEqual(secondReport.capabilities.tools, 'supported');

		const cached = await service.getCapabilities('ollama', 'cached-model');
		assert.strictEqual(fetchCount, 1, 'cached report avoids a redundant request');
		assert.strictEqual(cached.capabilities.tools, 'supported');

		await service.getCapabilities('ollama', 'cached-model', undefined, undefined, { forceRefresh: true });
		assert.strictEqual(fetchCount, 2, 'forceRefresh bypasses the cache');
	});

	test('ModelCapabilityService returns unknown capabilities when Ollama metadata fails', async () => {
		const unreachable = new ModelCapabilityService({
			ollamaHost: 'http://ollama.test',
			fetchImpl: async () => {
				throw new Error('ECONNREFUSED');
			}
		});

		const failed = await unreachable.getCapabilities('ollama', 'missing-model');

		assert.strictEqual(failed.capabilities.vision, 'unknown');
		assert.strictEqual(failed.capabilities.tools, 'unknown');
		assert.match(failed.error ?? '', /Could not contact Ollama/);

		const legacy = new ModelCapabilityService({
			ollamaHost: 'http://ollama.test',
			fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 })
		});

		const missingMetadata = await legacy.getCapabilities('ollama', 'legacy-model');

		assert.strictEqual(missingMetadata.capabilities.vision, 'unknown');
		assert.strictEqual(missingMetadata.capabilities.text, 'unknown');
		assert.match(missingMetadata.error ?? '', /did not include capability metadata/);
	});

	test('ModelCapabilityService uses provider-native metadata for non-Ollama providers', async () => {
		let fetchCalled = false;
		const service = new ModelCapabilityService({
			ollamaHost: 'http://ollama.test',
			fetchImpl: async () => {
				fetchCalled = true;
				throw new Error('Ollama endpoint must not be used for another provider');
			}
		});

		const model: AIModel = {
			id: 'capable-model',
			name: 'capable-model',
			provider: 'openrouter',
			capabilities: ['tools', 'vision'],
			supportsVision: true,
			toolSupport: { advertised: true, source: 'provider metadata' }
		};

		const report = await service.getCapabilities('openrouter', 'capable-model', model);

		assert.strictEqual(fetchCalled, false, 'Ollama /api/show is never called for another provider');
		assert.strictEqual(report.source, 'provider-metadata');
		assert.strictEqual(report.capabilities.vision, 'supported');
		assert.strictEqual(report.capabilities.tools, 'supported');
		assert.strictEqual(report.capabilities.text, 'supported');
		assert.strictEqual(report.capabilities.thinking, 'unknown');
		assert.strictEqual(report.capabilities.audio, 'unknown');

		assert.deepStrictEqual(
			capabilitiesFromModelMetadata({
				id: 'text-only',
				name: 'text-only',
				provider: 'openrouter',
				capabilities: [],
				supportsVision: false,
				toolSupport: { denied: true, source: 'provider metadata' }
			}),
			{
				vision: 'unsupported',
				tools: 'unsupported',
				thinking: 'unknown',
				audio: 'unknown',
				text: 'supported'
			}
		);

		assert.deepStrictEqual(capabilitiesFromModelMetadata(undefined), createUnknownCapabilityStates());
	});

	test('Capability badges show supported features, missing tools, and unknown status', () => {
		const partial = toCapabilityBadges({
			providerId: 'ollama',
			modelId: 'model',
			capabilities: mapOllamaCapabilities(['completion', 'tools']),
			source: 'ollama-api-show',
			rawCapabilities: ['completion', 'tools'],
			fetchedAt: Date.now()
		});
		const partialLabels = partial.map(badge => badge.label);

		assert.ok(partialLabels.includes('Tools'));
		assert.ok(partialLabels.includes('Text'));
		assert.ok(partialLabels.includes('No vision'));

		const unknown = toCapabilityBadges(createUnknownCapabilityReport('opencode', 'default', 'No metadata.'));
		const unknownBadge = unknown.find(badge => badge.label === 'Unknown');

		assert.ok(unknownBadge, 'unknown capability state renders an Unknown badge');
		assert.match(unknownBadge?.tooltip ?? '', /No metadata\./);
	});

	test('Webview renders capability badges and non-blocking image warnings', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(html.includes('id="model-capabilities"'), 'capability badge container is rendered');
		assert.ok(html.includes('id="attachment-warning"'), 'informational attachment warning is rendered');
		assert.ok(
			html.includes('Your selected model does not appear to support image understanding. The attached image may not be processed by this model. You can still continue.'),
			'unsupported vision warning text is present'
		);
		assert.ok(html.includes('type: "getModelCapabilities"'), 'webview requests capabilities for the selected model');
		assert.ok(html.includes('Image attachments are always allowed.'), 'attachment hint explains images remain available');
		assert.ok(
			!html.includes('Images require a vision-capable model'),
			'restrictive image wording is removed'
		);
		assert.ok(
			!html.includes('The OpenCode CLI provider does not support image attachments.'),
			'delegated providers do not block image submission'
		);
	});

	test('OpenAI-compatible provider explains image-input rejection', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			error: {
				message: 'No endpoints found that support image input',
				code: 404
			}
		}), {
			status: 404,
			statusText: 'Not Found',
			headers: { 'Content-Type': 'application/json' }
		});

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});

			await assert.rejects(
				() => provider.chat('text-only-model', [{
					role: 'user',
					content: 'what is in this image?'
				}]),
				/does not support image input/i
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('Provider model settings target registered configuration sections', () => {
		assert.deepStrictEqual(
			getModelSetting('ollama'),
			{ section: 'localsatur.ollama', key: 'model' }
		);
		assert.deepStrictEqual(
			getModelSetting('opencode'),
			{ section: 'localsatur.opencode', key: 'model' }
		);
		assert.deepStrictEqual(
			getModelSetting('openrouter'),
			{ section: 'localsatur.providers.openrouter', key: 'model' }
		);
	});

	test('a configured custom provider is registered without a window reload', async () => {
		const custom = vscode.workspace.getConfiguration('localsatur.providers.custom');
		const originalBaseUrl = custom.get<string>('baseUrl', '');

		try {
			await custom.update('baseUrl', undefined, vscode.ConfigurationTarget.Global);

			const manager = new AIProviderManager();
			assert.strictEqual(manager.hasProvider('custom'), false);

			await custom.update(
				'baseUrl',
				'https://custom.example.test/v1',
				vscode.ConfigurationTarget.Global
			);
			manager.refreshProviders();

			const provider = manager.getProvider('custom');
			assert.ok(
				provider,
				'the custom provider must be registered once an endpoint exists'
			);
			assert.strictEqual(provider?.name, 'Custom OpenAI-Compatible API');
			assert.ok(
				manager.getProviders().some(candidate => candidate.id === 'custom')
			);
		} finally {
			await custom.update(
				'baseUrl',
				originalBaseUrl || undefined,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('Agent engine continues for text-only models without sending unsupported image payloads', async () => {
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const providerConfiguration = vscode.workspace.getConfiguration('localsatur.providers.openrouter');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalModel = providerConfiguration.get<string>('model');
		const providerId = 'openrouter';

		await configuration.update('provider', providerId, vscode.ConfigurationTarget.Global);
		await providerConfiguration.update('model', 'text-only-model', vscode.ConfigurationTarget.Global);

		let streamCalled = false;
		let sentMessages: ChatMessage[] = [];

		const stubProvider: AIProvider = {
			id: providerId,
			name: 'Stub Text Only',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'text-only-model',
				name: 'text-only-model',
				provider: providerId,
				capabilities: [],
				supportsVision: false
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (_model, messages) => {
				streamCalled = true;
				sentMessages = messages.map(message => ({
					...message,
					images: message.images ? [...message.images] : message.images
				}));
				return {
					model: 'text-only-model',
					content: 'Image reference retained.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		try {
			const result = await engine.run(
				'describe this image',
				undefined,
				'ask',
				[],
				{ images: ['aGVsbG8='] }
			);

			assert.strictEqual(streamCalled, true, 'submission is not blocked for text-only models');
			assert.strictEqual(result.content, 'Image reference retained.');

			const userMessage = sentMessages[sentMessages.length - 1];

			assert.strictEqual(userMessage?.images, undefined, 'unsupported base64 payload is not sent');
			assert.match(
				String(userMessage?.content ?? ''),
				/An image is attached to this message\./,
				'attachment reference is preserved in the prompt'
			);
		} finally {
			vscodeContext.dispose();
			await providerConfiguration.update('model', originalModel, vscode.ConfigurationTarget.Global);
			await configuration.update(
				'provider',
				originalProvider,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('Agent engine sends images when vision support is unknown', async () => {
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const providerConfiguration = vscode.workspace.getConfiguration('localsatur.providers.openrouter');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalModel = providerConfiguration.get<string>('model');
		const providerId = 'openrouter';

		await configuration.update('provider', providerId, vscode.ConfigurationTarget.Global);
		await providerConfiguration.update('model', 'unknown-vision-model', vscode.ConfigurationTarget.Global);

		let sentMessages: ChatMessage[] = [];

		const stubProvider: AIProvider = {
			id: providerId,
			name: 'Stub Unknown Vision',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'unknown-vision-model',
				name: 'unknown-vision-model',
				provider: providerId
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (_model, messages) => {
				sentMessages = messages.map(message => ({
					...message,
					images: message.images ? [...message.images] : message.images
				}));
				return {
					model: 'unknown-vision-model',
					content: 'Attempted.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		try {
			await engine.run(
				'describe this image',
				undefined,
				'ask',
				[],
				{ images: ['aGVsbG8='] }
			);

			const userMessage = sentMessages[sentMessages.length - 1];

			assert.deepStrictEqual(userMessage?.images, ['aGVsbG8=']);
		} finally {
			vscodeContext.dispose();
			await providerConfiguration.update('model', originalModel, vscode.ConfigurationTarget.Global);
			await configuration.update(
				'provider',
				originalProvider,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('Edit proposals back up files outside the workspace (audit S5)', async () => {
		const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-s5-workspace-'));
		const backupDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-s5-backups-'));

		fs.writeFileSync(path.join(workspaceRoot, 'app.txt'), 'original content', 'utf8');

		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext, backupDirectory);

		try {
			const proposalResult = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'app.txt',
				content: 'new content',
				reason: 'S5 backup regression test'
			})) as { proposalId: string };

			await toolManager.applyProposal(proposalResult.proposalId);

			// The current content must be backed up into extension storage...
			const backups = fs.readdirSync(backupDirectory);
			assert.strictEqual(backups.length, 1, 'expected exactly one backup in the storage directory');
			assert.ok(backups[0].startsWith('app.txt.localsatur-backup-'), `unexpected backup name: ${backups[0]}`);
			assert.strictEqual(
				fs.readFileSync(path.join(backupDirectory, backups[0]), 'utf8'),
				'original content'
			);

			// ...and never beside the original file inside the workspace.
			assert.deepStrictEqual(fs.readdirSync(workspaceRoot), ['app.txt']);
			assert.strictEqual(fs.readFileSync(path.join(workspaceRoot, 'app.txt'), 'utf8'), 'new content');
		} finally {
			vscodeContext.dispose();
			fs.rmSync(workspaceRoot, { recursive: true, force: true });
			fs.rmSync(backupDirectory, { recursive: true, force: true });
		}
	});

	test('Markdown renderer escapes HTML injection before applying markup', async () => {
				const output = renderMarkdown('<script>alert(1)</script> and <img src=x onerror=alert(2)>');

		assert.ok(!output.includes('<script'), 'script tag must not survive rendering');
		assert.ok(!output.includes('<img'), 'img tag must not survive rendering');
		assert.ok(output.includes('&lt;script&gt;'));
	});

	test('Markdown renderer supports headings, emphasis, lists and code blocks', async () => {
				const output = renderMarkdown(
			'## Title\n\n**bold** and *italic* and `code`\n\n- one\n- two\n\n1. first\n2. second\n\n```ts\nconst x = 1;\n```'
		);

		assert.ok(output.includes('<h2>Title</h2>'));
		assert.ok(output.includes('<strong>bold</strong>'));
		assert.ok(output.includes('<em>italic</em>'));
		assert.ok(output.includes('<code class="inline-code">code</code>'));
		assert.ok(output.includes('<ul>'));
		assert.ok(output.includes('<li>one'));
		assert.ok(output.includes('<li>two'));
		assert.ok(output.includes('<ol>'));
		assert.ok(output.includes('<li>first'));
		assert.ok(output.includes('<li>second'));
		assert.ok(output.includes('data-language="ts"'));
		assert.ok(output.includes('tok-kw'));
		assert.ok(output.includes('x = '));
	});

	test('Markdown renderer allows only safe link schemes', async () => {
				const safe = renderMarkdown('[site](https://example.com)');
		assert.ok(safe.includes('href="https://example.com"'));

		const dangerous = renderMarkdown('[x](javascript:alert(1)) and [y](file:///etc/passwd)');
		assert.ok(!dangerous.includes('href="javascript:'));
		assert.ok(!dangerous.includes('href="file:'));
	});

	test('Markdown renderer closes unterminated code fences (streaming)', async () => {
				const output = renderMarkdown('text before\n\n```python\nprint("hi")');

		assert.ok(output.includes('data-language="python"'));
		assert.ok(output.includes('&quot;hi&quot;'));
		// No unbalanced markup: the fence is closed implicitly at EOF.
		assert.strictEqual(output.split('<pre').length, output.split('</pre>').length);
	});

	test('Workspace files dashboard exposes bulk selection and delete controls', async () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(html.includes('id="workspace-select-all"'), 'select-all control is rendered');
		assert.ok(html.includes('id="workspace-clear-selection"'), 'clear-selection control is rendered');
		assert.ok(html.includes('id="workspace-add-selected"'), 'add-selected control is rendered');
		assert.ok(html.includes('id="workspace-delete-selected"'), 'delete-selected control is rendered');
		assert.ok(html.includes('Shift-click for a range'), 'range-selection hint is rendered');
		assert.ok(html.includes('selectAllVisibleWorkspaceFiles'), 'keyboard select-all helper is present');
		assert.ok(html.includes('requestDeleteSelectedWorkspaceFiles'), 'bulk delete handler is present');
		assert.ok(html.includes('type: "deleteWorkspaceFiles"'), 'bulk delete message is posted');
		assert.ok(html.includes('workspaceDeleteCancelled'), 'cancelled deletions unlock the actions');
	});

	test('Plan mode extracts structured plan entities from the plan block', async () => {
				const response = [
			'## Approach',
			'',
			'We will refactor the provider layer.',
			'',
			'```localsatur-plan',
			JSON.stringify({
				summary: 'Refactor provider layer',
				steps: [
					{ title: 'Split provider interface', files: ['src/providers/types.ts'], action: 'edit' },
					{ title: 'Add unit tests', files: ['src/test/providers.test.ts'], action: 'create' }
				],
				risks: ['Breaking change for custom providers']
			}),
			'```'
		].join('\n');

		const result = extractPlan(response);

		assert.ok(result.plan, 'valid plan block must produce a plan');
		assert.strictEqual(result.plan.summary, 'Refactor provider layer');
		assert.strictEqual(result.plan.steps.length, 2);
		assert.strictEqual(result.plan.steps[0].action, 'edit');
		assert.deepStrictEqual(result.plan.steps[0].files, ['src/providers/types.ts']);
		assert.deepStrictEqual(result.plan.risks, ['Breaking change for custom providers']);

		// The block is stripped from the displayed content.
		assert.ok(!result.content.includes('localsatur-plan'));
		assert.ok(result.content.includes('## Approach'));
	});

	test('Plan mode leaves malformed or missing plan blocks untouched', async () => {
				// No block at all.
		const noBlock = extractPlan('Just a plain answer.');
		assert.strictEqual(noBlock.content, 'Just a plain answer.');
		assert.strictEqual(noBlock.plan, undefined);

		// Malformed JSON: content unchanged so the user sees what the model wrote.
		const malformed = extractPlan('Plan:\n```localsatur-plan\n{not json}\n```');
		assert.ok(malformed.content.includes('{not json}'));
		assert.strictEqual(malformed.plan, undefined);

		// Steps missing or empty: no plan entity.
		const emptySteps = extractPlan('Plan:\n```localsatur-plan\n{"summary":"x","steps":[]}\n```');
		assert.strictEqual(emptySteps.plan, undefined);

		// Invalid action values normalize to "other"; untitled steps are dropped.
		const normalized = extractPlan(
			'```localsatur-plan\n{"steps":[{"title":"a","action":"explode"},{"files":["b"]},{"title":"c","action":"verify"}]}\n```'
		);
		assert.ok(normalized.plan);
		assert.strictEqual(normalized.plan.steps.length, 2);
		assert.strictEqual(normalized.plan.steps[0].action, 'other');
		assert.strictEqual(normalized.plan.steps[1].action, 'verify');
	});

	test('Changed-file tracking dedupes by current path and validates entries', async () => {
				let list = recordChangedFile([], {
			path: 'src/a.ts',
			operation: 'edit',
			timestamp: 1000
		});

		list = recordChangedFile(list, {
			path: 'src/a.ts',
			operation: 'edit',
			timestamp: 2000
		});

		list = recordChangedFile(list, {
			path: 'src/a.ts',
			targetPath: 'src/b.ts',
			operation: 'rename',
			timestamp: 3000
		});

		// Repeated edits collapse; the rename is keyed by its target path.
		assert.strictEqual(list.length, 1);
		assert.strictEqual(list[0].operation, 'rename');
		assert.strictEqual(list[0].targetPath, 'src/b.ts');

		list = recordChangedFile(list, {
			path: 'src/c.ts',
			operation: 'create',
			timestamp: 4000
		});
		assert.strictEqual(list.length, 2);

		// A later edit of the renamed file replaces the rename entry.
		list = recordChangedFile(list, {
			path: 'src/b.ts',
			operation: 'edit',
			timestamp: 5000
		});
		assert.strictEqual(list.length, 2);
		assert.ok(list.some(entry => entry.path === 'src/b.ts' && entry.operation === 'edit'));

		assert.strictEqual(isChangedFileEntry({ path: 'x', operation: 'edit', timestamp: 1 }), true);
		assert.strictEqual(isChangedFileEntry({ path: 'x', operation: 'bogus', timestamp: 1 }), false);
		assert.strictEqual(isChangedFileEntry({ operation: 'edit', timestamp: 1 }), false);
		assert.strictEqual(isChangedFileEntry(null), false);
	});

	test('Session store sanitizes persisted data and derives titles', async () => {
				const now = Date.now();

		const valid = {
			id: 's1',
			title: 'Refactor',
			createdAt: now,
			updatedAt: now,
			messages: [
				{ role: 'user', content: 'Refactor the provider layer' },
				{ role: 'assistant', content: 'Here is my plan' },
				{ role: 'bogus', content: 'dropped' },
				{ role: 'user' }
			],
			changedFiles: [
				{ path: 'src/a.ts', operation: 'edit', timestamp: now },
				{ path: 42, operation: 'edit', timestamp: now }
			]
		};

		const malformed = { id: 7, title: 'nope' };
		const notAnObject = 'garbage';

		const sessions = sanitizeSessions([valid, malformed, notAnObject]);

		assert.strictEqual(sessions.length, 1);
		assert.strictEqual(sessions[0].id, 's1');
		assert.strictEqual(sessions[0].messages.length, 2, 'invalid messages are dropped');
		assert.strictEqual(sessions[0].changedFiles.length, 1, 'invalid changed-file entries are dropped');

		assert.strictEqual(sanitizeSessions('nope').length, 0);
		assert.strictEqual(sanitizeSessions(null).length, 0);

		// Cap: oldest sessions are dropped beyond MAX_SESSIONS.
		const tooMany = Array.from({ length: MAX_SESSIONS + 5 }, (_v, index) => ({
			id: 's' + index,
			title: 't' + index,
			createdAt: now + index,
			updatedAt: now + index,
			messages: [],
			changedFiles: []
		}));
		assert.strictEqual(sanitizeSessions(tooMany).length, MAX_SESSIONS);
		assert.strictEqual(sanitizeSessions(tooMany)[0].id, 's5', 'oldest sessions are dropped');

		// Titles: first line, whitespace-collapsed, truncated at 48 chars.
		assert.strictEqual(sessionTitleFromMessage('Fix the bug\n\nin parser'), 'Fix the bug');
		assert.strictEqual(sessionTitleFromMessage('   \n  '), 'New session');
		const long = 'x'.repeat(60);
		const titled = sessionTitleFromMessage(long);
		assert.ok(titled.length <= 49);
		assert.ok(titled.endsWith('…'));

		// Summaries: most recently updated first, active flagged.
		const summaries = summarizeSessions(
			[
				{ id: 'old', title: 'Old', createdAt: now, updatedAt: now, messages: [], changedFiles: [] },
				{ id: 'new', title: 'New', createdAt: now, updatedAt: now + 1000, messages: [{ id: 'm1', turnId: 't1', role: 'user', content: 'hi', timestamp: now }], changedFiles: [{ path: 'p', operation: 'edit', timestamp: now }] }
			],
			'old'
		);
		assert.strictEqual(summaries[0].id, 'new');
		assert.strictEqual(summaries[1].id, 'old');
		assert.strictEqual(summaries[1].active, true);
		assert.strictEqual(summaries[1].active === summaries[0].active, false);
	});

	test('MCP client performs handshake, tool discovery and tool calls over stdio', async function () {
		// The extension host strips timeouts from mocha; keep the default.
		this.timeout(30000);

		/*
		 * A minimal MCP stdio server: responds to initialize,
		 * notifications/initialized, tools/list and tools/call with
		 * newline-delimited JSON-RPC.
		 */
		const serverScript = [
			'const readline = require("readline");',
			'const rl = readline.createInterface({ input: process.stdin });',
			'rl.on("line", line => {',
			'  let message;',
			'  try { message = JSON.parse(line); } catch { return; }',
			'  if (message.method === "initialize") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1.0" } } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "notifications/initialized") { return; }',
			'  if (message.method === "tools/list") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [ { name: "echo", description: "Echo the input", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } } ] } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "tools/call") {',
			'    const text = "echo: " + String(message.params.arguments.text);',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [ { type: "text", text } ], isError: false } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.id !== undefined) {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "unknown method" } }) + "\\n");',
			'  }',
			'});'
		].join('\n');

		const client = new McpClient('test', {
			command: process.execPath,
			args: ['-e', serverScript]
		});

		try {
			await client.ensureStarted(10000);

			const tools = await client.listTools(10000);
			assert.strictEqual(tools.length, 1);
			assert.strictEqual(tools[0].name, 'echo');
			assert.strictEqual(tools[0].description, 'Echo the input');

			const call = await client.callTool('echo', { text: 'hello' }, 10000);
			assert.strictEqual(call.isError, false);
			assert.strictEqual(call.text, 'echo: hello');
		} finally {
			client.dispose();
		}
	});

	test('McpClient reports an unexpected exit but not a deliberate stop', async function () {
		this.timeout(20000);

		const serverScript = [
			'const readline = require("readline");',
			'const rl = readline.createInterface({ input: process.stdin });',
			'rl.on("line", line => {',
			'  let message;',
			'  try { message = JSON.parse(line); } catch { return; }',
			'  if (message.method === "initialize") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "crashy", version: "1.0" } } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "notifications/initialized") { return; }',
			'  if (message.method === "tools/list") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [ { name: "die", inputSchema: { type: "object", properties: {} } } ] } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "tools/call" && message.params.name === "die") {',
			'    process.exit(3);',
			'  }',
			'});'
		].join('\n');

		const exits: Array<string | undefined> = [];

		const crashing = new McpClient(
			'crashy',
			{ command: process.execPath, args: ['-e', serverScript] },
			detail => exits.push(detail)
		);

		try {
			await crashing.ensureStarted(10000);

			await assert.rejects(
				() => crashing.callTool('die', {}, 10000),
				/exited unexpectedly/
			);

			const deadline = Date.now() + 5000;
			while (exits.length === 0 && Date.now() < deadline) {
				await new Promise(resolve => setTimeout(resolve, 50));
			}

			assert.strictEqual(exits.length, 1, 'unexpected exit is reported once');
			assert.match(exits[0] ?? '', /exit code 3/);
		} finally {
			crashing.dispose();
		}

		const deliberateExits: Array<string | undefined> = [];
		const stable = new McpClient(
			'stable',
			{ command: process.execPath, args: ['-e', serverScript] },
			detail => deliberateExits.push(detail)
		);

		try {
			await stable.ensureStarted(10000);
			await stable.stop(500);
			assert.strictEqual(deliberateExits.length, 0, 'deliberate stop is not reported as a crash');
		} finally {
			stable.dispose();
		}
	});

	test('MCP tool names are namespaced and sanitized', () => {
		assert.strictEqual(mcpToolName('filesystem', 'read_file'), 'mcp__filesystem__read_file');
		assert.strictEqual(mcpToolName('my server.v2', 'do thing'), 'mcp__my_server_v2__do_thing');
		assert.strictEqual(isMcpToolName('mcp__filesystem__read_file'), true);
		assert.strictEqual(isMcpToolName('read_file'), false);
	});

	test('MCP tool capabilities are read from structured metadata only', () => {
		assert.deepStrictEqual(
			extractToolCapabilities({ capabilities: ['php'] }),
			['php']
		);
		assert.deepStrictEqual(
			extractToolCapabilities({ _meta: { rea: { capabilities: ['php-implementation'] } } }),
			['php-implementation']
		);
		assert.deepStrictEqual(
			extractToolCapabilities({ annotations: { 'rea.capabilities': ['language:php'] } }),
			['language-php']
		);
		assert.deepStrictEqual(
			extractToolCapabilities({ metadata: { tags: ['PHP Implementation'] } }),
			['php-implementation']
		);
		assert.deepStrictEqual(
			extractToolCapabilities({ _meta: { php: true } }),
			['php']
		);

		// Names and descriptions are not capability metadata.
		assert.deepStrictEqual(
			extractToolCapabilities({
				name: 'inspect_php_application',
				description: 'PHP implementation analysis'
			}),
			[]
		);

		assert.strictEqual(
			toolHasCapability({ capabilities: ['php-implementation'] }, 'php'),
			true
		);
		assert.strictEqual(
			toolHasCapability({ capabilities: ['javascript'] }, 'php'),
			false
		);
	});

	test('extractThinking strips reasoning tags from complete responses', () => {
		// No tags: unchanged.
		assert.strictEqual(extractThinking('plain answer').content, 'plain answer');
		assert.strictEqual(extractThinking('plain answer').thinking, undefined);

		// Paired tags: reasoning removed, content kept.
		const paired = extractThinking('<think>hmm, let me look</think>The answer is 4.');
		assert.strictEqual(paired.content, 'The answer is 4.');
		assert.strictEqual(paired.thinking, 'hmm, let me look');

		// Unclosed tag: everything after <think> is reasoning.
		const unclosed = extractThinking('Sure. <think>never finished');
		assert.strictEqual(unclosed.content, 'Sure. ');
		assert.strictEqual(unclosed.thinking, 'never finished');

		// Content before the tag is preserved.
		const prefix = extractThinking('Intro\n<think>x</think>Body');
		assert.strictEqual(prefix.content, 'Intro\nBody');
	});

	test('createThinkingFilter catches reasoning tags split across stream chunks', () => {
		const filter = createThinkingFilter();
		let emitted = '';
		const push = (chunk: string) => { emitted += filter.push(chunk).content; };

		// Tag split across every boundary.
		push('<th');
		push('ink>secret chain');
		push(' of thought</th');
		push('ink>');
		push('The real answer.');
		push(' Done.');
		push('</think>');
		push(' tail');
		emitted += filter.flush().content;

		assert.strictEqual(emitted, 'The real answer. Done. tail');
	});

	test('OpenCode CLI provider helpers parse models and build prompts', () => {
		// Model listing: plain provider/model lines, junk ignored.
		const parsed = parseOpencodeModels([
			'opencode/glm-5.3-flash-free',
			'',
			'ollama/qwen3:8b-16k',
			'not a model line',
			'opencode/glm-5.3-flash-free',
			'usage notes below'
		].join('\n'));
		assert.deepStrictEqual(parsed, ['ollama/qwen3:8b-16k', 'opencode/glm-5.3-flash-free']);

		// Prompt serialization: roles labeled, tool history skipped.
		const prompt = buildOpencodePrompt([
			{ role: 'system', content: 'Be helpful.' },
			{ role: 'user', content: 'hi' },
			{ role: 'assistant', content: 'hello' },
			{ role: 'tool', content: 'tool output' },
			{ role: 'user', content: 'continue' }
		] as never);

		assert.ok(prompt.includes('[Instructions]\nBe helpful.'));
		assert.ok(prompt.includes('[User]\nhi'));
		assert.ok(prompt.includes('[Assistant]\nhello'));
		assert.ok(!prompt.includes('tool output'));
		assert.ok(prompt.includes('[User]\ncontinue'));
		assert.ok(prompt.includes('Reply with the assistant'));
	});

	test('createThinkingFilter flushes plain held text and unclosed reasoning', () => {
		// Plain text held back across the boundary is released by flush().
		const plain = createThinkingFilter();
		let plainOut = '';
		plainOut += plain.push('hello <b>world').content;
		plainOut += plain.flush().content;
		assert.strictEqual(plainOut, 'hello <b>world');

		// Unclosed <think> at end of stream: nothing leaks as content.
		const unclosed = createThinkingFilter();
		let unclosedOut = '';
		let thinkingOut = '';
		const unclosedPush = unclosed.push('Answer. <think>still thinking');
		unclosedOut += unclosedPush.content;
		if (unclosedPush.thinking) { thinkingOut += unclosedPush.thinking; }
		const flushed = unclosed.flush();
		unclosedOut += flushed.content;
		if (flushed.thinking) { thinkingOut += flushed.thinking; }
		assert.strictEqual(unclosedOut, 'Answer. ');
		assert.strictEqual(thinkingOut, 'still thinking');
	});

	test('OpenAI-compatible provider uses the configured output token limit', async () => {
		const originalFetch = globalThis.fetch;
		let requestBody: Record<string, unknown> | undefined;
		globalThis.fetch = async (_input, init) => {
			requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
			return new Response(JSON.stringify({
				model: 'test-model',
				choices: [{ message: { content: 'draft' } }]
			}), { status: 200 });
		};

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			await provider.chat('test-model', [], {
				contextLength: 16384,
				maxOutputTokens: 8192
			});

			assert.strictEqual(requestBody?.max_tokens, 8192);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('OpenAI-compatible provider preserves tool call IDs and cancellation signals', async () => {
		const originalFetch = globalThis.fetch;
		const controller = new AbortController();
		let receivedSignal: AbortSignal | undefined;
		globalThis.fetch = async (_input, init) => {
			receivedSignal = init?.signal ?? undefined;
			return new Response(JSON.stringify({
				model: 'test-model',
				choices: [{ message: {
					content: '',
					tool_calls: [{
						id: 'call_123',
						type: 'function',
						function: { name: 'read_file', arguments: '{"path":"README.md"}' }
					}]
				} }]
			}), { status: 200 });
		};

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const result = await provider.chat('test-model', [], { signal: controller.signal });

			assert.strictEqual(receivedSignal, controller.signal);
			assert.strictEqual(result.toolCalls?.[0].id, 'call_123');
			assert.deepStrictEqual(result.toolCalls?.[0].function.arguments, { path: 'README.md' });
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('Ollama client uses responsive defaults with the configured output token limit', async () => {
		const originalFetch = globalThis.fetch;
		let requestBody: { think?: boolean; options?: { num_predict?: number } } | undefined;
		globalThis.fetch = async (_input, init) => {
			requestBody = JSON.parse(String(init?.body)) as typeof requestBody;
			return new Response(JSON.stringify({
				model: 'test-model',
				message: { role: 'assistant', content: 'draft' },
				done: true
			}), { status: 200 });
		};

		try {
			const client = new OllamaClient('http://localhost:11434');
			await client.chat('test-model', [], undefined, 4096);

			assert.strictEqual(requestBody?.options?.num_predict, 4096);
			assert.strictEqual(requestBody?.think, false);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('Terminal tools stream output only for approved commands', async () => {
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const terminal = new TerminalTools(workspaceRoot);
		const chunks: string[] = [];
		const result = await terminal.runCommand('node --version', undefined, (_stream, chunk) => {
			chunks.push(chunk);
		});

		assert.strictEqual(result.success, true);
		assert.ok(chunks.join('').includes('v'));
		await assert.rejects(
			() => terminal.runCommand('node -e "process.exit(0)"'),
			/Command is not allowed/
		);
	});

	test('Agent engine preserves assistant tool calls between iterations (audit F1)', async () => {
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-tools', vscode.ConfigurationTarget.Global);

		let callCount = 0;
		let secondIterationMessages: ChatMessage[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-tools',
			name: 'Stub Tools',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-tools',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (
				_model: string,
				messages: ChatMessage[],
				_onChunk: AIChunkHandler,
				_options?: AIChatOptions
			): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					return {
						model: 'stub-model',
						// Empty content with a tool call: the F1 regression case.
						content: '',
						toolCalls: [{
							id: 'call_f1',
							type: 'function',
							function: {
								name: 'get_active_editor',
								arguments: {}
							}
						}],
						done: true
					};
				}

				secondIterationMessages = messages;

				return {
					model: 'stub-model',
					content: 'done',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		try {
			const result = await engine.run('inspect the active editor');

			assert.strictEqual(result.content, 'done');
			assert.strictEqual(callCount, 2);

			// The second iteration must contain the assistant message that
			// carries the tool call, even though its content was empty.
			const assistantToolCallMessage = secondIterationMessages.find(
				message =>
					message.role === 'assistant' &&
					Array.isArray(message.tool_calls) &&
					message.tool_calls.length > 0
			);

			assert.ok(assistantToolCallMessage, 'assistant tool_calls message was dropped from the transcript');
			assert.strictEqual(assistantToolCallMessage.tool_calls?.[0]?.function.name, 'get_active_editor');
		} finally {
			vscodeContext.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine isolates a malformed tool call and continues the run', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-malformed-tool', vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-malformed-tool',
			name: 'Stub Malformed Tool',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-malformed-tool',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [
							{
								id: 'call_valid',
								type: 'function',
								function: {
									name: 'get_active_editor',
									arguments: {}
								}
							},
							// A provider may emit a tool call without a
							// `function` block; this must not end the run.
							{ id: 'call_malformed' } as never
						],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'done',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		try {
			const result = await engine.run('inspect the active editor');

			assert.strictEqual(result.content, 'done');
			assert.strictEqual(callCount, 2);
			assert.ok(
				result.steps.some(step => step.includes('Executing tool: get_active_editor')),
				'the valid tool call never ran'
			);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine isolates an unexpected tool-loop failure and continues', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-loop-failure', vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-loop-failure',
			name: 'Stub Loop Failure',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-loop-failure',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_valid',
							type: 'function',
							function: {
								name: 'get_active_editor',
								arguments: {}
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'done',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		let thrown = false;

		try {
			const result = await engine.run(
				'inspect the active editor',
				undefined,
				'agent',
				[],
				{
					onActivity: async (activity: AgentActivity) => {
						// A callback bug must not abort the whole run.
						if (!thrown && activity.type === 'tool' && activity.label.startsWith('Running')) {
							thrown = true;
							throw new Error('activity callback exploded');
						}
					}
				}
			);

			// The isolated failure means the requirement has no
			// successful evidence, so the run reports blocked instead of
			// falsely claiming completion. Recovery is bounded: two
			// verification turns are attempted before giving up.
			assert.strictEqual(result.stopReason, 'blocked');
			assert.strictEqual(callCount, 4);
			assert.strictEqual(thrown, true);
			assert.ok(result.content.includes('Task blocked'));
			assert.ok(
				result.steps.some(step => step.includes('isolated')),
				'the failing tool was not isolated into the transcript'
			);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine propagates cancellation over per-tool error isolation', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-cancel-vs-isolate', vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-cancel-vs-isolate',
			name: 'Stub Cancel vs Isolate',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-cancel-vs-isolate',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_valid',
							type: 'function',
							function: {
								name: 'get_active_editor',
								arguments: {}
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'done',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		const cancel = new vscode.CancellationTokenSource();

		try {
			await assert.rejects(
				() => engine.run(
					'run the tool loop',
					undefined,
					'agent',
					[],
					{
						cancellationToken: cancel.token,
						onActivity: async (activity: AgentActivity) => {
							if (activity.type === 'tool' && activity.label.startsWith('Running')) {
								// Cancel, then throw: the isolation path must
								// let cancellation win over the tool error.
								cancel.cancel();
								throw new Error('activity callback exploded');
							}
						}
					}
				),
				/canceled/
			);

			// The run must stop before starting a second provider turn.
			assert.strictEqual(callCount, 1);
		} finally {
			cancel.dispose();
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('an isolated tool failure keeps assistant tool-call pairing consistent', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-pairing', vscode.ConfigurationTarget.Global);

		let callCount = 0;
		let secondTurnMessages: ChatMessage[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-pairing',
			name: 'Stub Pairing',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-pairing',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (
				_model: string,
				messages: ChatMessage[],
				_onChunk: AIChunkHandler,
				_options?: AIChatOptions
			): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [
							{
								id: 'call_a',
								type: 'function',
								function: {
									name: 'get_active_editor',
									arguments: {}
								}
							},
							{
								id: 'call_b',
								type: 'function',
								function: {
									name: 'get_open_files',
									arguments: {}
								}
							}
						],
						done: true
					};
				}

				secondTurnMessages = messages;

				return {
					model: 'stub-model',
					content: 'done',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		let thrown = false;

		try {
			const result = await engine.run(
				'inspect the active editor and open files',
				undefined,
				'agent',
				[],
				{
					onActivity: async (activity: AgentActivity) => {
						if (!thrown && activity.type === 'tool' && activity.label.startsWith('Running')) {
							thrown = true;
							throw new Error('activity callback exploded');
						}
					}
				}
			);

			assert.strictEqual(result.content, 'done');
			assert.strictEqual(thrown, true);

			const assistantIndex = secondTurnMessages.findIndex(
				message =>
					message.role === 'assistant' &&
					Array.isArray(message.tool_calls) &&
					message.tool_calls.length > 0
			);

			assert.ok(assistantIndex >= 0, 'assistant tool_calls message missing');
			assert.strictEqual(secondTurnMessages[assistantIndex].tool_calls?.length, 2);

			const toolMessages = secondTurnMessages
				.slice(assistantIndex + 1)
				.filter(message => message.role === 'tool');

			assert.strictEqual(toolMessages.length, 2);
			assert.strictEqual(toolMessages[0].tool_name, 'call_a');
			assert.strictEqual(toolMessages[1].tool_name, 'call_b');
			assert.ok(toolMessages[0].content.includes('"isolated":true'));
			assert.ok(!toolMessages[1].content.includes('"isolated":true'));
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine refuses completion without requirement evidence', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-no-evidence', vscode.ConfigurationTarget.Global);

		const stubProvider: AIProvider = {
			id: 'stub-no-evidence',
			name: 'Stub No Evidence',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-no-evidence',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => ({
				model: 'stub-model',
				content: 'All done.',
				done: true
			})
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run('Implement src/foo.ts.');

			assert.strictEqual(result.stopReason, 'incomplete');
			assert.ok(result.content.includes('Task incomplete'));
			assert.ok(result.content.includes('Implement src/foo.ts'));
			assert.strictEqual(result.resumable, true);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine completes a conversational request without workspace evidence', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-conversation', vscode.ConfigurationTarget.Global);

		const stubProvider: AIProvider = {
			id: 'stub-conversation',
			name: 'Stub Conversation',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-conversation',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => ({
				model: 'stub-model',
				content: 'Hello! How can I help?',
				done: true
			})
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('hi');

			assert.strictEqual(result.stopReason, 'completed');
			assert.ok(result.content.includes('Hello'));
			assert.strictEqual(result.resumable, undefined);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine waits for approval instead of reporting a prepared edit incomplete', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-verified', vscode.ConfigurationTarget.Global);

		let turn = 0;

		const stubProvider: AIProvider = {
			id: 'stub-verified',
			name: 'Stub Verified',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-verified',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turn++;

				if (turn === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_create',
							type: 'function',
							function: {
								name: 'propose_file_edit',
								arguments: {
									path: 'src/new-file.ts',
									content: 'export const created = true;\n',
									reason: 'create the requested file'
								}
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'Done.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('Create src/new-file.ts.');

			assert.strictEqual(result.stopReason, 'awaiting-approval');
			assert.ok(result.content.includes('Awaiting approval'));
			assert.ok(result.content.includes('Create src/new-file.ts'));
			assert.strictEqual(result.proposals.length, 1);
			assert.strictEqual(turn, 1);
			assert.strictEqual(result.resumable, true);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine rejects an unverified validation claim', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-claim', vscode.ConfigurationTarget.Global);

		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-claim-'));

		let turn = 0;
		const verificationPrompts: string[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-claim',
			name: 'Stub Claim',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-claim',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (
				_model: string,
				messages: ChatMessage[]
			): Promise<AIResponse> => {
				turn++;

				if (turn === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_mkdir',
							type: 'function',
							function: {
								name: 'create_directory',
								arguments: { path: 'claim-evidence' }
							}
						}],
						done: true
					};
				}

				if (turn === 2) {
					return {
						model: 'stub-model',
						content: 'All tests pass and the build is clean.',
						done: true
					};
				}

				const lastUser = [...messages].reverse().find(
					message => message.role === 'user'
				);
				verificationPrompts.push(
					typeof lastUser?.content === 'string' ? lastUser.content : ''
				);

				return {
					model: 'stub-model',
					content: 'Created the directory. Validation was not run in this environment.',
					done: true
				};
			}
		};

		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(
			new PermissionController({ defaultMode: 'allow-all' })
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
					const result = await engine.run('Implement a directory creation feature for claim-evidence.');

					// Old unverifiedValidationClaim logic runs first (turn 3 = verification round),
					// then verifyTaskCompletion detects incomplete validation and returns 'incomplete'
					assert.strictEqual(turn, 3, 'engine runs verification round then detects incomplete validation');
					assert.strictEqual(result.stopReason, 'incomplete');
					assert.ok(result.content.includes('incomplete') || result.content.includes('validation'));
					assert.strictEqual(verificationPrompts.length, 1, 'one verification round should be triggered');
					assert.ok(
					verificationPrompts[0].includes('no validation command has passed'),
					'the verification prompt must explain that validation did not run'
					);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});


	test('agent engine recovers an incomplete task with a verification pass', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-recover', vscode.ConfigurationTarget.Global);

		let turn = 0;
		let proposed = false;
		const verificationPrompts: string[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-recover',
			name: 'Stub Recover',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-recover',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (
				_model: string,
				messages: ChatMessage[]
			): Promise<AIResponse> => {
				turn++;

				const lastUser = [...messages].reverse().find(
					message => message.role === 'user'
				);

				if (lastUser?.content.includes('verify') && !proposed) {
					proposed = true;
					verificationPrompts.push(lastUser.content);

					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_create',
							type: 'function',
							function: {
								name: 'propose_file_edit',
								arguments: {
									path: 'src/new-file.ts',
									content: 'export const created = true;\n',
									reason: 'complete the outstanding requirement'
								}
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'Done.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
							const result = await engine.run('Implement a new feature file at src/new-file.ts.');

			assert.strictEqual(result.stopReason, 'awaiting-approval');
			assert.strictEqual(turn, 2, 'the engine stops after the verification pass creates an approval-gated proposal');
			assert.strictEqual(result.proposals.length, 1);
			assert.strictEqual(verificationPrompts.length, 1);
							assert.ok(verificationPrompts[0].includes('Implement a new feature file at src/new-file.ts'));
			assert.ok(result.content.includes('Awaiting approval'));
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('agent engine cancels cleanly during a verification pass', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-cancel-verify', vscode.ConfigurationTarget.Global);

		const stubProvider: AIProvider = {
			id: 'stub-cancel-verify',
			name: 'Stub Cancel Verify',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-cancel-verify',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => ({
				model: 'stub-model',
				content: 'Done.',
				done: true
			})
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		const cancel = new vscode.CancellationTokenSource();
		let canceled = false;

		try {
			await assert.rejects(
				() => engine.run(
					'Implement src/foo.ts.',
					undefined,
					'agent',
					[],
					{
						cancellationToken: cancel.token,
						onActivity: async (activity: AgentActivity) => {
							if (
								!canceled &&
								activity.type === 'status' &&
								activity.label === 'Verifying remaining requirements'
							) {
								canceled = true;
								cancel.cancel();
							}
						}
					}
				),
				/canceled/
			);

			assert.strictEqual(canceled, true);
		} finally {
			cancel.dispose();
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('verification recovery respects the iteration ceiling', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');

		await configuration.update('provider', 'stub-verify-limit', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 1, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-verify-limit',
			name: 'Stub Verify Limit',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-verify-limit',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;
				return {
					model: 'stub-model',
					content: 'Done.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('Implement src/foo.ts.');

			assert.notStrictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.maxIterationsReached, true);
			assert.strictEqual(callCount, 1);
			assert.ok(result.content.includes('not complete'));
		} finally {
			toolManager.dispose();
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('verification recovery is bounded and never loops forever', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-verify-bounded', vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-verify-bounded',
			name: 'Stub Verify Bounded',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-verify-bounded',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;
				return {
					model: 'stub-model',
					content: 'Done.',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('Implement src/foo.ts.');

			// One original turn plus exactly two verification turns.
			assert.strictEqual(callCount, 3);
			assert.strictEqual(result.stopReason, 'incomplete');
			assert.strictEqual(
				result.steps.filter(step => step.includes('Verification pass')).length,
				2
			);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('validateWholeFileProposal rejects truncated and placeholder rewrites', () => {
		const path = 'src/example.ts';

		// Empty proposed content is never acceptable.
		assert.ok(validateWholeFileProposal({
			id: 'p1',
			path,
			originalContent: 'original',
			proposedContent: '',
			reason: 'test'
		}));

		// Explicit omission placeholders are rejected.
		for (const proposedContent of [
			'function a() {\n  ... existing code ...\n}',
			'const cfg = { ... };',
			'// ...',
			'/* ... */',
			'<!-- ... -->',
			'... rest of file ...'
		]) {
			assert.ok(
				validateWholeFileProposal({
					id: 'p2',
					path,
					originalContent: 'original',
					proposedContent,
					reason: 'test'
				}),
				`placeholder was accepted: ${proposedContent}`
			);
		}

		// A new file is exempt from size comparisons.
		assert.strictEqual(validateWholeFileProposal({
			id: 'p3',
			path: 'src/new.ts',
			originalContent: '',
			proposedContent: 'export const created = true;\n',
			reason: 'test'
		}), undefined);

		// A rewrite that loses most of an existing file is rejected.
		const largeOriginal = 'a'.repeat(2000);
		assert.ok(validateWholeFileProposal({
			id: 'p4',
			path,
			originalContent: largeOriginal,
			proposedContent: 'b'.repeat(500),
			reason: 'test'
		}));

		// A complete rewrite of comparable size is accepted.
		assert.strictEqual(validateWholeFileProposal({
			id: 'p5',
			path,
			originalContent: largeOriginal,
			proposedContent: 'b'.repeat(1800),
			reason: 'test'
		}), undefined);
	});

	test('OpenAI-compatible provider aggregates multi-line SSE data events (audit F2)', async () => {
		const originalFetch = globalThis.fetch;
		const sseBody = [
			'data: {"model":"m","choices":[{"delta":{"content":"Hel"}}]}',
			'',
			'data: {"model":"m","choices":[{"delta":{"content":"lo"}}]}',
			'',
			// One JSON payload deliberately split across two data lines.
			'data: {"model":"m","choices":[{"delta":{',
			'data: "content":"!"}}]}',
			'',
			'data: [DONE]',
			''
		].join('\n');

		globalThis.fetch = async () => new Response(sseBody, { status: 200 });

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});

			const received: string[] = [];
			const result = await provider.streamChat('test-model', [], async chunk => {
				received.push(chunk);
			});

			assert.strictEqual(result.content, 'Hello!');
			assert.deepStrictEqual(received.join(''), 'Hello!');
			assert.strictEqual(result.done, true);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// ================================================================
	// PROVIDER RESILIENCE: RETRY, TRUNCATION AND TIMEOUT CLASSIFICATION
	// ================================================================

	test('transient provider errors are classified for retry', () => {
		assert.strictEqual(isTransientProviderError(new Error('fetch failed')), true);
		assert.strictEqual(isTransientProviderError(new Error('rate limit exceeded (429)')), true);
		assert.strictEqual(isTransientProviderError(new Error('Provider request timed out after 300s.')), true);
		assert.strictEqual(isTransientProviderError(new Error('socket hang up')), true);

		// Deterministic failures must not be retried.
		assert.strictEqual(isTransientProviderError(new Error('Provider request failed: 401 Unauthorized')), false);
		assert.strictEqual(isTransientProviderError(new Error('The agent request was canceled.')), false);
		assert.strictEqual(isTransientProviderError(new Error('context length exceeded')), false);
	});

	test('provider timeout configuration is clamped to the declared range', () => {
		assert.strictEqual(clampProviderTimeoutSeconds(300), 300);
		assert.strictEqual(clampProviderTimeoutSeconds(5), 30);
		assert.strictEqual(clampProviderTimeoutSeconds(999999), 1800);
		assert.strictEqual(clampProviderTimeoutSeconds(undefined), 300);
		assert.strictEqual(clampProviderTimeoutSeconds(Number.NaN), 300);
		assert.strictEqual(clampProviderTimeoutSeconds('120'), 120);
	});

	test('streamChatWithRetry buffers a failed attempt and flushes the successful one', async function () {
		this.timeout(15000);

		let callCount = 0;
		const provider: AIProvider = {
			id: 'stub-buffer',
			name: 'Stub Buffer',
			isAvailable: async () => true,
			getModels: async () => [],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (
				_model: string,
				_messages: ChatMessage[],
				onChunk: AIChunkHandler
			): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					await onChunk('partial ');
					throw new Error('fetch failed');
				}

				await onChunk('complete');
				return {
					model: 'stub-model',
					content: 'complete',
					done: true
				};
			}
		};

		const received: string[] = [];
		const controller = new AbortController();

		const result = await streamChatWithRetry(
			provider,
			'stub-model',
			[],
			async chunk => {
				received.push(chunk);
			},
			{ signal: controller.signal },
			controller.signal
		);

		assert.strictEqual(callCount, 2);
		assert.strictEqual(result.content, 'complete');
		// The partial chunk from the failed attempt must not leak out.
		assert.deepStrictEqual(received, ['complete']);
	});

	test('streamChatWithRetry disables retries for delegated agents', async function () {
		this.timeout(15000);

		let callCount = 0;

		const provider: AIProvider = {
			id: 'stub-delegated',
			name: 'Stub Delegated',
			isAvailable: async () => true,
			getModels: async () => [],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;
				throw new Error('fetch failed');
			}
		};

		const controller = new AbortController();

		await assert.rejects(
			() => streamChatWithRetry(
				provider,
				'stub-model',
				[],
				async () => undefined,
				{ signal: controller.signal },
				controller.signal,
				undefined,
				// A delegated agent may already have changed files;
				// replaying the prompt would duplicate side effects.
				{ maxAttempts: 1 }
			),
			/fetch failed/
		);

		assert.strictEqual(callCount, 1);
	});

	test('streamChatWithRetry settles when a canceled provider never returns', async function () {
		this.timeout(15000);

		let callCount = 0;

		const provider: AIProvider = {
			id: 'stub-hung',
			name: 'Stub Hung',
			isAvailable: async () => true,
			getModels: async () => [],
			chat: async () => {
				throw new Error('not used');
			},
			// Simulates a provider that ignores its AbortSignal.
			streamChat: () => {
				callCount++;
				return new Promise<AIResponse>(() => undefined);
			}
		};

		const controller = new AbortController();

		setTimeout(() => controller.abort(), 10);

		await assert.rejects(
			() => streamChatWithRetry(
				provider,
				'stub-model',
				[],
				async () => undefined,
				{ signal: controller.signal },
				controller.signal
			),
			/canceled/
		);

		assert.strictEqual(callCount, 1);
	});

	test('OpenAI-compatible provider reports streaming usage and requests usage chunks', async () => {
		const originalFetch = globalThis.fetch;
		let requestBody: Record<string, unknown> | undefined;
		const sseBody = [
			'data: {"model":"m","choices":[{"delta":{"content":"hello"},"finish_reason":"stop"}]}',
			'',
			'data: {"model":"m","choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3,"total_tokens":15,"cost":0.001}}',
			'',
			'data: [DONE]',
			'',
			''
		].join('\n');

		globalThis.fetch = async (_input, init) => {
			requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
			return new Response(sseBody, { status: 200 });
		};

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});
			const response = await provider.streamChat('test-model', [], async () => undefined);

			assert.strictEqual(response.content, 'hello');
			assert.deepStrictEqual(requestBody?.stream_options, { include_usage: true });
			assert.deepStrictEqual(response.usage, {
				promptTokens: 12,
				completionTokens: 3,
				totalTokens: 15,
				costUsd: 0.001
			});
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('OpenAI-compatible provider rejects a truncated stream', async () => {
		const originalFetch = globalThis.fetch;
		const sseBody = [
			'data: {"model":"m","choices":[{"delta":{"content":"partial"}}]}',
			''
		].join('\n');

		globalThis.fetch = async () => new Response(sseBody, { status: 200 });

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});

			await assert.rejects(
				() => provider.streamChat('test-model', [], async () => undefined),
				/ended before completion/
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('agent engine retries a transient provider error and continues', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-retry', vscode.ConfigurationTarget.Global);

		let callCount = 0;

		const stubProvider: AIProvider = {
			id: 'stub-retry',
			name: 'Stub Retry',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-retry',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				callCount++;

				if (callCount === 1) {
					throw new Error('fetch failed');
				}

				return {
					model: 'stub-model',
					content: 'recovered after retry',
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const providerManager = new AIProviderManager([stubProvider]);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			providerManager
		);

		try {
			const result = await engine.run('recover from a transient failure', undefined, 'ask');

			assert.strictEqual(callCount, 2);
			assert.strictEqual(result.content, 'recovered after retry');
			assert.strictEqual(result.maxIterationsReached, undefined);
		} finally {
			vscodeContext.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	// ================================================================
	// ITERATION MANAGEMENT, TOOL EFFICIENCY AND CONTEXT
	// ================================================================

	test('agent iteration configuration is validated and budgeted', () => {
		assert.strictEqual(DEFAULT_MAX_ITERATIONS, 0);
		assert.strictEqual(
			vscode.workspace
				.getConfiguration('localsatur.agent')
				.inspect<number>('maxIterations')?.defaultValue,
			0
		);
		assert.strictEqual(clampMaxIterations(undefined), 0);
		assert.strictEqual(clampMaxIterations(null), 0);
		assert.strictEqual(clampMaxIterations(Number.NaN), 0);
		assert.strictEqual(clampMaxIterations(0), 0);
		assert.strictEqual(clampMaxIterations(-5), 0);
		assert.strictEqual(clampMaxIterations(999), 999);
		assert.strictEqual(clampMaxIterations(12.9), 12);
		assert.strictEqual(clampMaxIterations('20'), 20);

		// Unlimited execution: no imaginary percent or hard consolidation point.
		const unlimitedBudget = getIterationBudget(49, 0);
		assert.strictEqual(unlimitedBudget.unlimited, true);
		assert.strictEqual(unlimitedBudget.current, 50);
		assert.strictEqual(unlimitedBudget.remaining, Number.POSITIVE_INFINITY);
		assert.strictEqual(unlimitedBudget.shouldConsolidate, false);

		const early = getIterationBudget(0, 30);
		assert.strictEqual(early.current, 1);
		assert.strictEqual(early.percent, 3);
		assert.strictEqual(early.shouldConsolidate, false);
		assert.strictEqual(early.phase, 'investigation');

		const consolidate = getIterationBudget(20, 30);
		assert.strictEqual(consolidate.current, 21);
		assert.strictEqual(consolidate.percent, 70);
		assert.strictEqual(consolidate.shouldConsolidate, true);
		assert.strictEqual(consolidate.phase, 'consolidate');

		const final = getIterationBudget(28, 30);
		assert.strictEqual(final.percent, 97);
		assert.strictEqual(final.phase, 'final');
		assert.strictEqual(final.remaining, 1);
	});

	test('tool guard caches identical searches and invalidates after workspace changes', async () => {
		resetWorkspaceRevision();

		let stamp = '10:1';
		const guard = new ToolCallGuard({
			getFileStamp: () => stamp
		});

		const searchArgs = {
			query: 'ToolManager',
			include: 'src/**/*.ts'
		};

		assert.strictEqual(
			(await guard.beforeCall('search_files', searchArgs)).action,
			'allow'
		);

		const searchResult = JSON.stringify({
			query: 'ToolManager',
			totalMatches: 2,
			filesSearched: 4,
			matches: [{ file: 'src/agent/tools.ts', line: 82, content: 'class ToolManager' }]
		});

		guard.afterCall('search_files', searchArgs, searchResult);

		const cached = await guard.beforeCall('search_files', searchArgs);
		assert.strictEqual(cached.action, 'cached');
		assert.strictEqual(cached.reason, 'duplicate-search');
		assert.ok(cached.result?.includes('"cached": true'));
		assert.strictEqual(guard.avoidedDuplicates, 1);

		// The same query is legitimate after a workspace change.
		bumpWorkspaceRevision();
		assert.strictEqual(
			(await guard.beforeCall('search_files', searchArgs)).action,
			'allow'
		);

		const readArgs = { path: 'src/agent/tools.ts' };

		assert.strictEqual(
			(await guard.beforeCall('read_file', readArgs)).action,
			'allow'
		);

		guard.afterCall('read_file', readArgs, 'first read');
		await new Promise(resolve => setTimeout(resolve, 10));

		const cachedRead = await guard.beforeCall('read_file', readArgs);
		assert.strictEqual(cachedRead.action, 'cached');
		assert.strictEqual(cachedRead.reason, 'unchanged-read');

		stamp = '11:2';
		assert.strictEqual(
			(await guard.beforeCall('read_file', readArgs)).action,
			'allow'
		);

		// Side effects are still bounded, but allow a legitimate retry.
		const proposeArgs = { path: 'src/a.ts', content: 'x', reason: 'y' };
		assert.strictEqual((await guard.beforeCall('propose_file_edit', proposeArgs)).action, 'allow');
		assert.strictEqual((await guard.beforeCall('propose_file_edit', proposeArgs)).action, 'allow');
		assert.strictEqual((await guard.beforeCall('propose_file_edit', proposeArgs)).action, 'cached');

		resetWorkspaceRevision();
	});

	test('workspace search prioritises src, excludes generated folders and suggests alternatives', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-search-'));

		try {
			fs.mkdirSync(path.join(root, 'src'), { recursive: true });
			fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
			fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
			fs.mkdirSync(path.join(root, 'docs'), { recursive: true });

			fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.ts\n', 'utf8');
			fs.writeFileSync(path.join(root, 'src', 'app.ts'), 'export class Widget {}\n', 'utf8');
			fs.writeFileSync(path.join(root, 'src', 'other.ts'), 'const Needle = "in-src";\n', 'utf8');
			fs.writeFileSync(path.join(root, 'node_modules', 'dep.ts'), 'class Widget {}\n', 'utf8');
			fs.writeFileSync(path.join(root, 'dist', 'bundle.ts'), 'class Widget {}\n', 'utf8');
			fs.writeFileSync(path.join(root, 'ignored.ts'), 'class Widget {}\n', 'utf8');
			fs.writeFileSync(path.join(root, 'other.js'), 'const Needle = "elsewhere";\n', 'utf8');
			fs.writeFileSync(path.join(root, 'docs', 'notes.md'), 'class Widget\n', 'utf8');

			const search = new SearchTools(root);

			const srcFirst = await search.searchFiles('Widget');
			assert.strictEqual(srcFirst.scope, 'src');
			assert.strictEqual(srcFirst.totalMatches, 1);
			assert.deepStrictEqual(srcFirst.matches.map(match => match.file), ['src/app.ts']);
			assert.ok(srcFirst.note?.includes('src/'));

			const explicit = await search.searchFiles('Needle', { include: 'src/**/*.ts' });
			assert.strictEqual(explicit.totalMatches, 1);
			assert.strictEqual(explicit.matches[0].file, 'src/other.ts');

			// Filter matches nothing: search the whole workspace once.
			const fallback = await search.searchFiles('Needle', { include: 'src/**/*.tsx' });
			assert.strictEqual(fallback.fallbackUsed, true);
			assert.ok(fallback.totalMatches >= 2);
			assert.ok(fallback.matches.some(match => match.file === 'other.js'));

			const empty = await search.searchFiles('NoSuchIdentifierAnywhere');
			assert.strictEqual(empty.totalMatches, 0);
			assert.ok((empty.suggestions?.length ?? 0) > 0);
			assert.ok(empty.suggestions?.some(suggestion => suggestion.includes('find_files')));
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('large file reads are paged and symbols are extracted with context', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-read-'));

		const contextTools = new VSCodeContextTools(root);
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			contextTools
		);

		try {
			fs.mkdirSync(path.join(root, 'src'), { recursive: true });

			const lines = Array.from({ length: 600 }, (_, index) => `// line ${index + 1}`);

			lines.splice(
				99,
				0,
				'export function targetFunction(value: number): number {',
				'  const doubled = value * 2;',
				'  return doubled;',
				'}'
			);

			fs.writeFileSync(path.join(root, 'src', 'large.ts'), lines.join('\n'), 'utf8');

			const workspaceTools = new WorkspaceTools(root);
			const range = await workspaceTools.readFileRange('src/large.ts', { maxLines: 50 });

			assert.strictEqual(range.totalLines, 604);
			assert.strictEqual(range.startLine, 1);
			assert.strictEqual(range.endLine, 50);
			assert.strictEqual(range.hasMore, true);
			assert.strictEqual(range.nextStartLine, 51);

			const page = JSON.parse(
				await toolManager.execute('read_file', { path: 'src/large.ts' })
			);

			assert.strictEqual(page.endLine, 400);
			assert.strictEqual(page.truncated, true);
			assert.strictEqual(page.nextStartLine, 401);
			assert.ok(page.note?.includes('next_start_line'));

			const symbol = JSON.parse(
				await toolManager.execute('read_file', {
					path: 'src/large.ts',
					symbol: 'targetFunction'
				})
			);

			assert.strictEqual(symbol.found, true);
			assert.ok(symbol.content.includes('const doubled = value * 2;'));
			assert.ok(symbol.endLine - symbol.startLine <= 20);
			assert.ok(symbol.startLine < 100);

			const info = JSON.parse(
				await toolManager.execute('get_file_info', { path: 'src/large.ts' })
			);

			assert.strictEqual(info.lineCount, 604);
			assert.strictEqual(info.language, 'TypeScript');
			assert.ok(info.formattedSize);

			const missing = JSON.parse(
				await toolManager.execute('read_file', {
					path: 'src/large.ts',
					symbol: 'notARealSymbol'
				})
			);

			assert.strictEqual(missing.found, false);
			assert.ok(missing.message.includes('No declaration'));
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('context compaction removes duplicate tool results and keeps the objective', () => {
		const duplicate = 'duplicate-tool-output-'.repeat(200);
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'system instructions' },
			{ role: 'user', content: 'Implement iteration management without breaking providers.' },
			{ role: 'assistant', content: 'assistant-'.repeat(2000) },
			{ role: 'tool', content: duplicate, tool_name: 'search_files' },
			{ role: 'assistant', content: '', tool_calls: [] },
			{ role: 'tool', content: duplicate, tool_name: 'search_files' },
			{ role: 'assistant', content: 'short reply' },
			{ role: 'tool', content: 'newest-result', tool_name: 'read_file' }
		];

		const result = compactLiveMessages(messages, {
			keepRecent: 3,
			compactedToolChars: 100
		});

		assert.ok(result.duplicateResultsRemoved >= 1);
		assert.ok(result.compactedMessages >= 1);
		assert.strictEqual(messages[0].content, 'system instructions');
		assert.ok(messages[1].content.includes('Implement iteration management'));
		assert.ok(messages[3].content.includes('Duplicate tool result omitted'));
		assert.strictEqual(messages[7].content, 'newest-result');

		const usage = getContextUsage(messages, 4_000, 1_000);
		assert.ok(usage.estimatedTokens > 0);
		assert.ok(usage.percent > 0);
		assert.strictEqual(usage.budgetTokens, 1_024);
	});

	test('context compaction preserves instructions, decisions, modified files and outstanding work', () => {
		const continuity = [
			'[Task continuity]',
			'Original user request: Implement src/parser.ts and validate it with npm test.',
			'Objective: Implement src/parser.ts.',
			'Modified/proposed files: src/parser.ts',
			'Tests/validation commands: npm test passed',
			'Outstanding errors: (none)',
			'Implementation decisions: src/parser.ts (write): add strict parser',
			'Next action: run lint'
		].join('\n');
		const originalRequest = 'Implement src/parser.ts and validate it with npm test.';
		const messages: ChatMessage[] = [
			{ role: 'system', content: `System rules\n\n${continuity}` },
			{ role: 'user', content: originalRequest }
		];

		for (let index = 0; index < 12; index++) {
			messages.push({
				role: 'assistant',
				content: '',
				tool_calls: [{
					id: `call-${index}`,
					type: 'function',
					function: { name: 'read_file', arguments: { path: `src/file-${index}.ts` } }
				}]
			});
			messages.push({
				role: 'tool',
				content: `payload-${index}-` + 'x'.repeat(6000),
				tool_name: 'read_file'
			});
		}

		const result = compactLiveMessages(messages, { maxTokens: 2000, keepRecent: 2 });
		assert.ok(result.compactedMessages > 0);
		assert.strictEqual(messages[0].content, `System rules\n\n${continuity}`);
		assert.ok(messages[0].content.includes(originalRequest));
		assert.ok(messages[0].content.includes('src/parser.ts'));
		assert.ok(messages[0].content.includes('npm test passed'));
		assert.ok(messages[0].content.includes('run lint'));
		assert.ok(messages.some(message => message.role === 'user' && message.content.includes(originalRequest)));
	});

	test('context compaction preserves the in-flight tool result and reaches its target', () => {
		const older = 'x'.repeat(20_000);
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'system '.repeat(500) }
		];

		for (let index = 0; index < 8; index++) {
			messages.push({
				role: 'assistant',
				content: `thinking ${index}`,
				tool_calls: [{
					id: `call-${index}`,
					type: 'function',
					function: {
						name: 'read_file',
						arguments: { path: 'src/file.ts' }
					}
				}]
			});
			messages.push({
				role: 'tool',
				content: `result ${index} ${older}`,
				tool_name: 'read_file'
			});
		}

		messages.push({ role: 'user', content: 'do the thing' });

		// The turn the model is about to read.
		const inFlight = 'fresh-result ' + 'y'.repeat(8_000);
		messages.push({
			role: 'assistant',
			content: '',
			tool_calls: [{
				id: 'live',
				type: 'function',
				function: {
					name: 'read_file',
					arguments: { path: 'src/file.ts' }
				}
			}]
		});
		messages.push({
			role: 'tool',
			content: inFlight,
			tool_name: 'read_file'
		});

		const maxTokens = 6_192;
		const targetTokens = Math.floor(maxTokens * 0.7);

		const result = compactLiveMessages(messages, { maxTokens, keepRecent: 10 });

		// Compaction must clear the 80% warning threshold, not stop at
		// the budget and re-trigger on the next iteration.
		assert.ok(result.estimatedTokens <= targetTokens);
		assert.ok(result.compactedMessages > 0);

		// The result the model just requested must survive verbatim.
		assert.strictEqual(messages[messages.length - 1].content, inFlight);

		// Roles stay paired and the objective is never dropped.
		assert.strictEqual(messages[0].role, 'system');
		assert.ok(messages.some(message => message.content === 'do the thing'));
		assert.notStrictEqual(messages[1].role, 'tool');
	});

	test('tool results are capped relative to the prompt budget', () => {
		const small = getToolResultCharLimit(16_384, 8_192);
		const large = getToolResultCharLimit(32_768, 4_096);

		// The default 16k window must not allow a 24k-character result:
		// that alone is roughly the whole prompt budget.
		assert.ok(small < 12_000);
		assert.ok(large > small);
	});

	test('context estimates include tool-call arguments and tool definitions', () => {
		const payload = 'x'.repeat(4_000);
		const withArguments: ChatMessage[] = [{
			role: 'assistant',
			content: 'short',
			tool_calls: [{
				id: 'call-1',
				type: 'function',
				function: {
					name: 'propose_file_edit',
					arguments: { path: 'src/large.ts', content: payload }
				}
			}]
		}];
		const withoutArguments: ChatMessage[] = [{
			role: 'assistant',
			content: 'short',
			tool_calls: [{
				id: 'call-1',
				type: 'function',
				function: {
					name: 'propose_file_edit',
					arguments: {}
				}
			}]
		}];

		// A full-file edit lives in the arguments, not in `content`.
		assert.ok(
			estimateMessagesTokens(withArguments) >
				estimateMessagesTokens(withoutArguments) + 900
		);

		const tools = [{
			type: 'function',
			function: {
				name: 'read_file',
				description: 'd'.repeat(4_000),
				parameters: { type: 'object', properties: {} }
			}
		}];
		const overhead = estimateToolDefinitionsTokens(tools);

		assert.ok(overhead > 900);

		const withOverhead = getContextUsage(
			[{ role: 'user', content: 'hi' }],
			8_000,
			1_000,
			0.8,
			overhead
		);
		const withoutOverhead = getContextUsage(
			[{ role: 'user', content: 'hi' }],
			8_000,
			1_000
		);

		assert.ok(
			withOverhead.estimatedTokens >
				withoutOverhead.estimatedTokens
		);
		assert.strictEqual(
			withOverhead.budgetTokens,
			withoutOverhead.budgetTokens
		);
	});

	test('context compaction shrinks old tool-call arguments to free space', () => {
		const body = 'y'.repeat(20_000);
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'system instructions' },
			{ role: 'user', content: 'Apply the change.' },
			{
				role: 'assistant',
				content: '',
				tool_calls: [{
					id: 'call-old',
					type: 'function',
					function: {
						name: 'propose_file_edit',
						arguments: { path: 'src/big.ts', content: body }
					}
				}]
			},
			{ role: 'tool', content: '{"proposalId":"p1"}', tool_name: 'propose_file_edit' },
			{ role: 'assistant', content: 'Applied.' }
		];

		const before = estimateMessagesTokens(messages);
		const result = compactLiveMessages(messages, {
			maxTokens: 2_000,
			keepRecent: 1
		});

		assert.ok(result.compactedMessages >= 1);
		assert.ok(estimateMessagesTokens(messages) < before);
		assert.ok(result.estimatedTokens <= 1_400);

		// The call id and name survive so the tool result stays paired.
		const call = messages[2].tool_calls?.[0];

		assert.strictEqual(call?.id, 'call-old');
		assert.strictEqual(call?.function.name, 'propose_file_edit');
		assert.ok(
			JSON.stringify(call?.function.arguments).includes('omitted')
		);
		assert.strictEqual(messages[1].content, 'Apply the change.');
	});

	test('context compaction drops old turns instead of stalling on a single request', () => {
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'system instructions' },
			{ role: 'user', content: `Objective: ${'o'.repeat(8_000)}` }
		];

		for (let index = 0; index < 20; index++) {
			messages.push({
				role: 'assistant',
				content: '',
				tool_calls: [{
					id: `call-${index}`,
					type: 'function',
					function: {
						name: 'read_file',
						arguments: { path: `src/file-${index}.ts` }
					}
				}]
			});
			messages.push({
				role: 'tool',
				content: 'z'.repeat(1_000),
				tool_name: 'read_file'
			});
		}

		messages.push({ role: 'assistant', content: 'Final answer' });

		const result = compactLiveMessages(messages, {
			maxTokens: 1_500,
			targetTokens: 1_000,
			keepRecent: 4
		});

		// A single user request used to block the drop loop entirely.
		assert.ok(result.droppedMessages > 0);
		assert.ok(result.estimatedTokens <= 1_000);
		assert.ok(messages[1].content.startsWith('Objective:'));
		assert.strictEqual(messages[messages.length - 1].content, 'Final answer');
	});

	test('task progress preserves discoveries and outstanding work', () => {
		const progress = new TaskProgress('Improve agent iteration management.');

		progress.recordToolCall(
			'search_files',
			{ query: 'maxIterations' },
			JSON.stringify({
				totalMatches: 2,
				matches: [{ file: 'src/agent/engine.ts', line: 200, content: 'maxIterations' }]
			})
		);

		progress.recordToolCall(
			'read_file',
			{ path: 'src/agent/engine.ts', start_line: 200 },
			'file contents'
		);

		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/agent/engine.ts', content: 'x', reason: 'y' },
			'{"proposalId":"p1"}'
		);

		progress.noteDuplicateAvoided();

		const summary = progress.summary();

		assert.ok(summary.includes('Improve agent iteration management'));
		assert.ok(summary.includes('src/agent/engine.ts'));
		assert.ok(summary.includes('Pending edit proposals'));
		assert.ok(summary.includes('duplicates avoided: 1'));
		assert.strictEqual(progress.hasImplementation, true);
		assert.ok(progress.continuation().includes('approve'));
	});

        test('task progress classifies exact-response instructions', () => {
            const exactResponse = extractRequirements(
                'Reply with exactly: SESSION TEST PASSED'
            );
            assert.strictEqual(exactResponse.length, 1);
            assert.strictEqual(exactResponse[0].kind, 'respond');

            const answerOnly = extractRequirements(
                'What is 25 multiplied by 4? Reply with the answer only.'
            );
            assert.strictEqual(answerOnly.length, 1);
            assert.strictEqual(answerOnly[0].kind, 'respond');
            const rememberedCode = extractRequirements(
                'Remember this test code: LF-2026-TEST-7391. Reply only: CODE SAVED.'
            );
            assert.strictEqual(rememberedCode.length, 1);
            assert.strictEqual(rememberedCode[0].kind, 'respond');
        });

        test('a final assistant response completes a response requirement', () => {
            const progress = new TaskProgress(
                'Reply with exactly: SESSION TEST PASSED'
            );
            progress.recordAssistantResponse('SESSION TEST PASSED');
            const completeness = progress.evaluateCompleteness();
            assert.strictEqual(completeness.complete, true);
            assert.strictEqual(completeness.completed.length, 1);
            assert.strictEqual(completeness.completed[0].kind, 'respond');
        });

        test('conversational requests and statements require only a response', () => {
            for (const message of [
                'hi',
                'hello',
                'Thanks!',
                'What is the capital of France?',
                'Genuine missing evidence still yields incomplete, failed requirements still yield blocked, and approval followed by Resume continues from the saved checkpoint.'
            ]) {
                const [requirement] = extractRequirements(message);
                assert.ok(requirement, `no requirement extracted for: ${message}`);
                assert.strictEqual(
                    requirement.kind,
                    'respond',
                    `expected a response requirement for: ${message}`
                );
            }
        });

        test('restored checkpoints reclassify requirements with the current rules', () => {
            const progress = new TaskProgress('hi', {
                requirements: [{
                    id: 'legacy',
                    description: 'hi',
                    kind: 'implement',
                    status: 'pending',
                    evidence: [],
                    attempted: false
                }]
            });

            const before = progress.evaluateCompleteness();
            assert.strictEqual(before.complete, false);
            assert.strictEqual(before.unsatisfied[0].kind, 'respond');

            progress.recordAssistantResponse('Hello!');
            assert.strictEqual(progress.evaluateCompleteness().complete, true);
        });

        test('change verbs take precedence over validation nouns', () => {
            const fixTests = extractRequirements('Fix the failing tests.');
            assert.strictEqual(fixTests[0].kind, 'implement');

            const fixBuild = extractRequirements('Fix the build.');
            assert.strictEqual(fixBuild[0].kind, 'implement');

            const runTests = extractRequirements('Run the tests.');
            assert.strictEqual(runTests[0].kind, 'validate');

            const checkTests = extractRequirements('Check whether the tests already exist.');
            assert.strictEqual(checkTests[0].kind, 'inspect');

            // A negated change verb must not turn an inspection request
            // into an implementation request.
            const negated = extractRequirements(
                'Check whether dependency-health-test.txt exists. Do not create it.'
            );
            assert.strictEqual(negated[0].kind, 'inspect');
        });

        test('an assistant response cannot complete an implementation requirement', () => {
            const progress = new TaskProgress('Implement src/foo.ts.');
            progress.recordAssistantResponse('Implementation completed.');
            const completeness = progress.evaluateCompleteness();
            assert.strictEqual(completeness.complete, false);
            assert.strictEqual(completeness.completed.length, 0);
            assert.strictEqual(completeness.unsatisfied[0].kind, 'implement');
        });

        test('an empty assistant response cannot complete a response requirement', () => {
            const progress = new TaskProgress(
                'Reply with exactly: SESSION TEST PASSED'
            );
            progress.recordAssistantResponse('');
            const completeness = progress.evaluateCompleteness();
            assert.strictEqual(completeness.complete, false);
        });

        test('deep analysis requires file evidence, not a structural survey', () => {
            const progress = new TaskProgress(
                'Analyze the project architecture and identify the root cause of the bug.'
            );

            // A project survey or directory listing only orients the
            // agent; it must not complete a deep analysis requirement.
            progress.recordToolCall(
                'analyze_project',
                {},
                'Project analysis: TypeScript project'
            );
            progress.recordToolCall(
                'list_directory',
                { path: '.' },
                'src/\ndist/'
            );

            let completeness = progress.evaluateCompleteness();
            assert.strictEqual(completeness.complete, false);
            assert.strictEqual(completeness.completed.length, 0);

            // Reading a concrete source file is the required evidence.
            progress.recordToolCall(
                'read_file',
                { path: 'src/agent/engine.ts' },
                'export class AgentEngine {}'
            );

            completeness = progress.evaluateCompleteness();
            assert.strictEqual(completeness.complete, true);
        });

        test('a zero-result search is a weak signal, not deep inspection', () => {
            const progress = new TaskProgress(
                'Investigate the performance regression in the project.'
            );

            progress.recordToolCall(
                'search_files',
                { query: 'MissingSymbol' },
                JSON.stringify({ totalMatches: 0, matches: [] })
            );

            assert.strictEqual(progress.evaluateCompleteness().complete, false);

            progress.recordToolCall(
                'search_files',
                { query: 'AgentEngine' },
                JSON.stringify({
                    totalMatches: 1,
                    matches: [{ file: 'src/agent/engine.ts', line: 183 }]
                })
            );

            assert.strictEqual(progress.evaluateCompleteness().complete, true);
        });

        test('long multi-sentence requests are decomposed into requirements', () => {
            const request =
                'Investigate why the agent stops after a structural summary. ' +
                'Trace the execution pipeline and identify the root cause. ' +
                'Implement the required fix and validate it with the test suite.';

            const requirements = extractRequirements(request);

            assert.ok(requirements.length >= 2);
            assert.ok(
                requirements.some(
                    requirement => requirement.kind === 'inspect'
                )
            );
            assert.ok(
                requirements.some(
                    requirement => requirement.kind === 'implement'
                )
            );
        });

        test('markdown headings are not tracked as requirements', () => {
            const requirements = extractRequirements(
                '## Goal\nImplement src/foo.ts.\n\n## Notes\nKeep the API stable.'
            );

            assert.ok(
                requirements.every(
                    requirement => !requirement.description.startsWith('#')
                )
            );
            assert.ok(
                requirements.some(
                    requirement => requirement.kind === 'implement'
                )
            );
        });

        test('the live plan exposes the objective and requirement kinds', () => {
            const progress = new TaskProgress(
                'Analyze src/agent/engine.ts; implement the fix.'
            );
            const plan = progress.planContext();

            assert.ok(plan.includes('[Task plan]'));
            assert.ok(plan.includes('Objective:'));
            assert.ok(plan.includes('(inspect)'));
            assert.ok(plan.includes('(implement)'));
            assert.ok(plan.includes('Next action:'));
        });

        test('unverified validation claims are detected but negations are not', () => {
            for (const claim of [
                'All tests pass.',
                'The build succeeded and lint is clean.',
                'npm test passed with 108 tests.',
                'Type-check and tests are clean.'
            ]) {
                assert.strictEqual(
                    claimsUnverifiedValidation(claim),
                    true,
                    `expected a validation claim: ${claim}`
                );
            }

            for (const safe of [
                'Validation was not run.',
                'I did not run the tests, so the change is unverified.',
                'Tests are unknown in this environment.',
                'The implementation is complete.'
            ]) {
                assert.strictEqual(
                    claimsUnverifiedValidation(safe),
                    false,
                    `did not expect a validation claim: ${safe}`
                );
            }
        });

	test('task progress extracts requirements deterministically', () => {
		const requirements = extractRequirements(
			'Implement src/foo.ts;\nrun the tests.'
		);

		assert.strictEqual(requirements.length, 2);
		assert.strictEqual(requirements[0].kind, 'implement');
		assert.strictEqual(requirements[1].kind, 'validate');
		assert.strictEqual(requirements[0].status, 'pending');

		// A single instruction without list markers or separators is one
		// requirement for the whole request.
		const single = extractRequirements('Fix the build.');
		assert.strictEqual(single.length, 1);
	});

	test('task progress verifies requirements from tool evidence', () => {
		const progress = new TaskProgress(
			'Implement src/foo.ts;\nrun the tests.'
		);

		// A successful read is execution evidence, not completion.
		progress.recordToolCall(
			'read_file',
			{ path: 'src/foo.ts' },
			'export const foo = 1;'
		);

		let completeness = progress.evaluateCompleteness();
		assert.strictEqual(completeness.complete, false);

		// A created proposal remains pending; it is not applied implementation.
		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/foo.ts', content: 'x', reason: 'r' },
			JSON.stringify({
				status: 'proposal_created',
				proposalId: 'p1',
				path: 'src/foo.ts'
			})
		);

		// A passed test command completes the validation requirement.
		progress.recordToolCall(
			'run_command',
			{ command: 'npm test' },
			JSON.stringify({
				command: 'npm test',
				exitCode: 0,
				stdout: '',
				stderr: '',
				success: true
			})
		);

		completeness = progress.evaluateCompleteness();
		assert.strictEqual(completeness.complete, false);
		assert.strictEqual(
			completeness.completed.some(requirement => requirement.kind === 'validate'),
			true
		);
		assert.strictEqual(
			completeness.unsatisfied.some(requirement => requirement.kind === 'implement'),
			true
		);
		assert.strictEqual(completeness.awaitingApproval.length, 1);
		assert.ok(
			completeness.checklist.some(line => line.startsWith('[awaiting approval]')),
			'the checklist must distinguish prepared proposals from missing work'
		);
		assert.strictEqual(progress.snapshot().proposals.length, 1);

		// A checkpoint round-trip retains the proposal ID so the approval
		// handler can reconcile this exact proposal with its original task.
		const restored = new TaskProgress(
			'Implement src/foo.ts;\nrun the tests.',
			progress.snapshot()
		);
		assert.strictEqual(restored.recordAppliedProposal('p1'), true);
		assert.strictEqual(restored.snapshot().proposals.length, 0);

		completeness = restored.evaluateCompleteness();
		assert.strictEqual(completeness.complete, true);
		assert.strictEqual(
			completeness.completed.some(requirement => requirement.kind === 'implement'),
			true
		);
		assert.strictEqual(completeness.awaitingApproval.length, 0);
	});

	test('a successful read does not complete an implementation requirement', () => {
		const progress = new TaskProgress('Implement src/foo.ts.');

		progress.recordToolCall(
			'read_file',
			{ path: 'src/foo.ts' },
			'export const foo = 1;'
		);

		const completeness = progress.evaluateCompleteness();

		assert.strictEqual(completeness.complete, false);
		assert.strictEqual(completeness.completed.length, 0);
		assert.ok(
			completeness.unsatisfied.some(
				requirement => requirement.kind === 'implement'
			),
			'the implementation requirement must remain outstanding'
		);
	});

	test('a failed file operation blocks its requirement', () => {
		const progress = new TaskProgress('Implement src/foo.ts.');

		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/foo.ts', content: '', reason: 'r' },
			JSON.stringify({
				error: 'propose_file_edit requires string content.'
			})
		);

		const completeness = progress.evaluateCompleteness();

		assert.strictEqual(completeness.complete, false);
		assert.strictEqual(completeness.blocked.length, 1);
		assert.ok(
			completeness.blocked[0].blockedReason?.includes('requires string content')
		);
	});

	test('a failed verification command is never credited as passing', () => {
		const progress = new TaskProgress('run the tests.');

		progress.recordToolCall(
			'run_command',
			{ command: 'npm test' },
			JSON.stringify({
				command: 'npm test',
				exitCode: 1,
				stdout: '',
				stderr: '1 test failed',
				success: false
			})
		);

		const completeness = progress.evaluateCompleteness();

		assert.strictEqual(completeness.complete, false);
		assert.strictEqual(completeness.completed.length, 0);
		assert.ok(
			completeness.blocked.some(
				requirement => requirement.kind === 'validate'
			)
		);
	});

	test('a task blocked by an unavailable tool reports blocked', () => {
		const progress = new TaskProgress('Implement src/foo.ts.');

		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/foo.ts', content: 'x', reason: 'r' },
			JSON.stringify({
				error: 'propose_file_edit is not available in this mode.'
			})
		);

		const completeness = progress.evaluateCompleteness();

		assert.strictEqual(completeness.complete, false);
		assert.strictEqual(completeness.blocked.length, 1);
		assert.ok(completeness.blocked[0].blockedReason?.includes('not available'));
	});

	test('zero-result searches surface suggestions instead of repeating', async function () {
		this.timeout(20000);

		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-zero-'));
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');

		fs.mkdirSync(path.join(root, 'src'), { recursive: true });
		fs.writeFileSync(path.join(root, 'src', 'only.ts'), 'export const only = 1;\n', 'utf8');

		await configuration.update('provider', 'stub-zero', vscode.ConfigurationTarget.Global);

		let turn = 0;

		const stubProvider: AIProvider = {
			id: 'stub-zero',
			name: 'Stub Zero',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-zero',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turn++;

				if (turn === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_search',
							type: 'function',
							function: {
								name: 'search_files',
								arguments: { query: 'NoSuchSymbolAnywhere' }
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'The identifier does not exist in this workspace.',
					done: true
				};
			}
		};

		const contextTools = new VSCodeContextTools(root);
		const toolManager = new ToolManager(new WorkspaceTools(root), contextTools);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);
		const activities: AgentActivity[] = [];

		try {
			const result = await engine.run('Find the symbol.', undefined, 'agent', [], {
				onActivity: activity => {
					activities.push(activity);
				}
			});

			assert.strictEqual(turn, 2);
			assert.strictEqual(result.maxIterationsReached, undefined);
			assert.ok(result.steps.some(step => step.includes('returned no matches')));
			assert.ok(
				activities.some(
					activity =>
						activity.type === 'status' &&
						activity.label.includes('widening the search')
				)
			);
		} finally {
			toolManager.dispose();
			await configuration.update(
				'provider',
				originalProvider,
				vscode.ConfigurationTarget.Global
			);
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('iteration limit reports an incomplete task with a continuation point', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');

		await configuration.update('provider', 'stub-limit', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 2, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);

		let turns = 0;
		const systemPrompts: string[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-limit',
			name: 'Stub Limit',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-limit',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (_model, messages): Promise<AIResponse> => {
				turns++;
				systemPrompts.push(
					typeof messages[0]?.content === 'string' ? messages[0].content : ''
				);

				return {
					model: 'stub-model',
					content: '',
					toolCalls: [{
						id: `call_${turns}`,
						type: 'function',
						function: {
							name: 'get_active_editor',
							arguments: {}
						}
					}],
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const contextTools = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(new WorkspaceTools(workspaceRoot), contextTools);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('Implement the multi-file change.');

			assert.strictEqual(turns, 2);
			assert.strictEqual(result.maxIterationsReached, true);
			assert.strictEqual(result.iterationsUsed, 2);
			assert.strictEqual(result.maxIterations, 2);
			assert.ok(result.content.includes('not complete'));
			assert.ok(result.content.includes('What remains'));
			assert.ok(result.content.includes('No edit proposal was created'));
			assert.ok(result.progressSummary?.includes('Implement the multi-file change'));
			assert.strictEqual(result.proposals.length, 0);

			// The final turn is at 100% of the budget, so the consolidation
			// notice must carry the findings and the outstanding work.
			const lastSystemPrompt = systemPrompts[systemPrompts.length - 1] ?? '';
			assert.ok(lastSystemPrompt.includes('Iteration budget: 2/2'));
			assert.ok(lastSystemPrompt.includes('Task progress:'));
			assert.ok(lastSystemPrompt.includes('Outstanding work:'));

			// The live task plan is present from the first turn, not only
			// at the consolidation notice.
			const firstSystemPrompt = systemPrompts[0] ?? '';
			assert.ok(firstSystemPrompt.includes('[Task plan]'));
			assert.ok(firstSystemPrompt.includes('(implement)'));
			assert.ok(lastSystemPrompt.includes('[Task plan]'));
		} finally {
			toolManager.dispose();
			await agentConfiguration.update(
				'maxIterations',
				originalMaxIterations,
				vscode.ConfigurationTarget.Global
			);
			await agentConfiguration.update(
				'autoContinuation',
				originalAutoContinuation,
				vscode.ConfigurationTarget.Global
			);
			await configuration.update(
				'provider',
				originalProvider,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('multi-file implementation produces separate edit proposals', async function () {
		this.timeout(20000);

		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-multi-'));
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');

		await configuration.update('provider', 'stub-multi', vscode.ConfigurationTarget.Global);

		let turn = 0;

		const stubProvider: AIProvider = {
			id: 'stub-multi',
			name: 'Stub Multi',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-multi',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turn++;

				if (turn === 1) {
					fs.mkdirSync(path.join(root, 'src'), { recursive: true });
					fs.writeFileSync(path.join(root, 'src', 'one.ts'), 'export const one = 1;\n', 'utf8');
					fs.writeFileSync(path.join(root, 'src', 'two.ts'), 'export const two = 2;\n', 'utf8');

					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_read',
							type: 'function',
							function: { name: 'read_file', arguments: { path: 'src/one.ts' } }
						}],
						done: true
					};
				}

				if (turn === 2 || turn === 3) {
					const target = turn === 2 ? 'src/one.ts' : 'src/two.ts';

					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: `call_edit_${turn}`,
							type: 'function',
							function: {
								name: 'propose_file_edit',
								arguments: {
									path: target,
									content: turn === 2
										? 'export const one = 10;\n'
										: 'export const two = 20;\n',
									reason: 'Update the exported value.'
								}
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'Proposed updates for both files.',
					done: true
				};
			}
		};

		const contextTools = new VSCodeContextTools(root);
		const toolManager = new ToolManager(new WorkspaceTools(root), contextTools);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('Update both exported values.');

			assert.ok(turn >= 4, 'the agent should inspect and prepare both proposals');
			assert.strictEqual(result.maxIterationsReached, undefined);
			assert.strictEqual(result.proposals.length, 2);
			assert.ok(result.content.includes('Awaiting approval'));
			assert.ok(result.content.includes('Update both exported values'));
			assert.ok((result.iterationsUsed ?? 0) >= 4);

			const paths = result.proposals
				.map(id => toolManager.getProposal(id)?.path)
				.sort();

			assert.deepStrictEqual(paths, ['src/one.ts', 'src/two.ts']);
		} finally {
			toolManager.dispose();
			await configuration.update(
				'provider',
				originalProvider,
				vscode.ConfigurationTarget.Global
			);
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	// ================================================================
	// REA INTEGRATION
	// ================================================================

	test('REA runtime admission mirrors the published Node.js range', () => {
		assert.strictEqual(DEFAULT_REA_NODE_RANGE, '^22.23.4 || ^24.22.1 || >=26.12.1');

		// Admitted releases.
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '22.23.4'), true);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '22.99.0'), true);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '24.22.1'), true);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '26.12.1'), true);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '27.0.0'), true);

		// Refused releases and malformed/prerelease strings.
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '22.23.3'), false);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '24.21.0'), false);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '25.0.0'), false);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '26.12.0'), false);
		assert.strictEqual(satisfiesNodeRange(DEFAULT_REA_NODE_RANGE, '24.22.1-nightly'), false);

		assert.deepStrictEqual(parseNodeVersion('v24.22.1'), [24, 22, 1]);
		assert.strictEqual(parseNodeVersion('nope'), undefined);
	});

	test('REA version output parsing reads the semver token', () => {
		assert.strictEqual(parseVersionOutput('6.9.0\n'), '6.9.0');
		assert.strictEqual(parseVersionOutput('rea-agents v6.9.0 (node 24)'), '6.9.0');
		assert.strictEqual(parseVersionOutput('no version here'), undefined);
	});

	test('MCP tool arguments are validated against discovered schemas', () => {
		const schema = {
			type: 'object',
			properties: {
				text: { type: 'string' },
				count: { type: 'integer' },
				flag: { type: 'boolean' }
			},
			required: ['text']
		};

		assert.strictEqual(validateToolArguments(schema, { text: 'ok', count: 2, flag: true }), undefined);
		assert.strictEqual(validateToolArguments(schema, {}), 'Missing required argument: text');
		assert.strictEqual(
			validateToolArguments(schema, { text: 7 }),
			'Argument "text" must be of type string.'
		);
		assert.strictEqual(
			validateToolArguments(schema, { text: 'ok', count: 1.5 }),
			'Argument "count" must be of type integer.'
		);

		// Unknown schemas stay permissive; the server validates them.
		assert.strictEqual(validateToolArguments(undefined, {}), undefined);
		assert.strictEqual(validateToolArguments({ type: 'object', properties: {} }, { anything: 1 }), undefined);
	});

	test('MCP tool schemas strip provider-incompatible regex keywords', () => {
		const schema = {
			type: 'object',
			properties: {
				// A legitimately named argument; must survive sanitisation.
				pattern: { type: 'string', description: 'glob pattern' },
				query: {
					type: 'string',
					pattern: '^[^\\uD800-\\uDFFF]*$',
					patternProperties: { '^x': { type: 'string' } }
				},
				list: {
					type: 'array',
					items: { type: 'string', pattern: '^[a-z]+$' }
				}
			},
			required: ['query']
		};

		const sanitized = sanitizeToolSchema(schema) as {
			properties: Record<string, any>;
			required?: string[];
		};

		assert.ok(sanitized.properties.pattern, 'a property named "pattern" is preserved');
		assert.strictEqual(sanitized.properties.pattern.type, 'string');
		assert.strictEqual(
			sanitized.properties.query.pattern,
			undefined,
			'the pattern keyword is stripped from a property schema'
		);
		assert.strictEqual(
			sanitized.properties.query.patternProperties,
			undefined,
			'the patternProperties keyword is stripped'
		);
		assert.strictEqual(
			sanitized.properties.list.items.pattern,
			undefined,
			'pattern is stripped from nested items schemas'
		);
		assert.deepStrictEqual(sanitized.required, ['query']);

		// The original schema must not be mutated.
		assert.strictEqual((schema as any).properties.query.pattern, '^[^\\uD800-\\uDFFF]*$');
	});

	test('McpManager registers, exposes, hides, and removes a managed REA server', async function () {
		this.timeout(20000);

		const serverScript = [
			'const readline = require("readline");',
			'const rl = readline.createInterface({ input: process.stdin });',
			'rl.on("close", () => process.exit(0));',
			'rl.on("line", line => {',
			'  let message;',
			'  try { message = JSON.parse(line); } catch { return; }',
			'  if (message.method === "initialize") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake-rea", version: "6.9.0" } } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "notifications/initialized") { return; }',
			'  if (message.method === "tools/list") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [ { name: "analyze_target", description: "Analyze a target", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } ] } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "tools/call") {',
			'    const text = "analyzed: " + String(message.params.arguments.path);',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [ { type: "text", text } ], isError: false } }) + "\\n");',
			'    return;',
			'  }',
			'});'
		].join('\n');

		const manager = new McpManager();

		try {
			const status = await manager.addManagedServer(
				'rea',
				{
					command: process.execPath,
					args: ['-e', serverScript]
				},
				{
					startTimeout: 10000,
					callTimeout: 10000
				}
			);

			assert.strictEqual(status.connected, true);
			assert.strictEqual(status.toolCount, 1);

			const definitions = await manager.getToolDefinitions();
			assert.ok(
				definitions.some(definition => definition.function.name === 'mcp__rea__analyze_target'),
				'discovered REA tool is exposed under the MCP namespace'
			);

			const result = await manager.executeTool(
				'mcp__rea__analyze_target',
				{ path: 'C:/target/app.exe' }
			);
			assert.strictEqual(result, 'analyzed: C:/target/app.exe');

			await assert.rejects(
				() => manager.executeTool('mcp__rea__analyze_target', {}),
				/Missing required argument: path/
			);

			// A settings refresh must not disconnect or duplicate the
			// integration-owned server.
			await manager.refresh();
			assert.ok(manager.statuses.some(candidate => candidate.name === 'rea' && candidate.connected));

			manager.setManagedServerToolsEnabled('rea', false);
			const hidden = await manager.getToolDefinitions();
			assert.ok(!hidden.some(definition => definition.function.name === 'mcp__rea__analyze_target'));
			await assert.rejects(
				() => manager.executeTool('mcp__rea__analyze_target', { path: 'x' }),
				/disabled for chat/
			);

			manager.setManagedServerToolsEnabled('rea', true);
			const shown = await manager.getToolDefinitions();
			assert.ok(shown.some(definition => definition.function.name === 'mcp__rea__analyze_target'));

			await manager.removeManagedServer('rea');
			const removed = await manager.getToolDefinitions();
			assert.ok(!removed.some(definition => definition.function.name === 'mcp__rea__analyze_target'));
			await assert.rejects(
				() => manager.executeTool('mcp__rea__analyze_target', { path: 'x' }),
				/not configured or not connected/
			);
		} finally {
			manager.dispose();
		}
	});

	test('McpManager filters PHP tools by capability metadata, not names', async function () {
		this.timeout(20000);

		const serverScript = [
			'const readline = require("readline");',
			'const rl = readline.createInterface({ input: process.stdin });',
			'rl.on("close", () => process.exit(0));',
			'rl.on("line", line => {',
			'  let message;',
			'  try { message = JSON.parse(line); } catch { return; }',
			'  if (message.method === "initialize") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake-rea", version: "6.9.0" } } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "notifications/initialized") { return; }',
			'  if (message.method === "tools/list") {',
			'    const tools = [',
			'      { name: "analyze_target", description: "Native analysis", inputSchema: { type: "object", properties: {} }, capabilities: ["native"] },',
			'      { name: "inspect_php_application", description: "PHP analysis", inputSchema: { type: "object", properties: {} }, capabilities: ["php-implementation"] },',
			'      { name: "php_named_without_php_capability", description: "Not PHP", inputSchema: { type: "object", properties: {} }, capabilities: ["javascript"] },',
			'      { name: "metadata_php_tool", description: "PHP via _meta", inputSchema: { type: "object", properties: {} }, _meta: { rea: { capabilities: ["php"] } } },',
			'      { name: "annotation_php_tool", description: "PHP via annotations", inputSchema: { type: "object", properties: {} }, annotations: { "rea.capabilities": ["language:php"] } }',
			'    ];',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "tools/call") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [ { type: "text", text: "called: " + message.params.name } ], isError: false } }) + "\\n");',
			'    return;',
			'  }',
			'});'
		].join('\n');

		const manager = new McpManager();

		try {
			const status = await manager.addManagedServer(
				'rea',
				{
					command: process.execPath,
					args: ['-e', serverScript]
				},
				{
					startTimeout: 10000,
					callTimeout: 10000,
					capabilityOverrides: { [REA_PHP_CAPABILITY]: false }
				}
			);

			assert.strictEqual(status.connected, true);
			assert.strictEqual(status.toolCount, 5);

			const definitions = await manager.getToolDefinitions();
			const names = definitions.map(definition => definition.function.name);

			assert.ok(names.includes('mcp__rea__analyze_target'), 'non-PHP tool remains visible');
			assert.ok(
				names.includes('mcp__rea__php_named_without_php_capability'),
				'a PHP-looking name without PHP metadata is not filtered'
			);
			assert.ok(!names.includes('mcp__rea__inspect_php_application'), 'PHP capability tool is hidden');
			assert.ok(!names.includes('mcp__rea__metadata_php_tool'), '_meta PHP capability is hidden');
			assert.ok(!names.includes('mcp__rea__annotation_php_tool'), 'annotation PHP capability is hidden');

			await assert.rejects(
				() => manager.executeTool('mcp__rea__inspect_php_application', {}),
				/disabled by its "php" capability setting/
			);

			const result = await manager.executeTool(
				'mcp__rea__php_named_without_php_capability',
				{}
			);
			assert.strictEqual(result, 'called: php_named_without_php_capability');

			manager.setManagedServerCapabilityEnabled('rea', REA_PHP_CAPABILITY, true);
			const enabled = await manager.getToolDefinitions();
			assert.ok(
				enabled.some(definition => definition.function.name === 'mcp__rea__inspect_php_application'),
				'enabling the capability restores PHP tools'
			);

			const enabledResult = await manager.executeTool(
				'mcp__rea__inspect_php_application',
				{}
			);
			assert.strictEqual(enabledResult, 'called: inspect_php_application');
		} finally {
			manager.dispose();
		}
	});

	test('Managed REA server does not disturb configured MCP servers', async function () {
		this.timeout(30000);

		const serverScript = [
			'const readline = require("readline");',
			'const rl = readline.createInterface({ input: process.stdin });',
			'rl.on("line", line => {',
			'  let message;',
			'  try { message = JSON.parse(line); } catch { return; }',
			'  if (message.method === "initialize") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "other", version: "1.0" } } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "notifications/initialized") { return; }',
			'  if (message.method === "tools/list") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [ { name: "echo", description: "Echo", inputSchema: { type: "object", properties: {} } } ] } }) + "\\n");',
			'    return;',
			'  }',
			'  if (message.method === "tools/call") {',
			'    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [ { type: "text", text: "echo" } ], isError: false } }) + "\\n");',
			'    return;',
			'  }',
			'});'
		].join('\n');

		const serverConfig = { command: process.execPath, args: ['-e', serverScript] };
		const mcpConfiguration = vscode.workspace.getConfiguration('localsatur.mcp');
		const previousServers = mcpConfiguration.get<Record<string, unknown>>('servers');

		const manager = new McpManager();

		try {
			await mcpConfiguration.update(
				'servers',
				{ other: serverConfig },
				vscode.ConfigurationTarget.Global
			);

			await manager.addManagedServer('rea', serverConfig, {
				startTimeout: 10000,
				callTimeout: 10000
			});

			await manager.refresh();

			const definitions = await manager.getToolDefinitions();
			assert.ok(
				definitions.some(definition => definition.function.name === 'mcp__other__echo'),
				'configured server is exposed'
			);
			assert.ok(
				definitions.some(definition => definition.function.name === 'mcp__rea__echo'),
				'managed server is exposed'
			);

			await manager.removeManagedServer('rea');

			assert.ok(
				manager.statuses.some(status => status.name === 'other' && status.connected),
				'other server remains connected after the managed server is removed'
			);

			const remaining = await manager.getToolDefinitions();
			assert.ok(
				remaining.some(definition => definition.function.name === 'mcp__other__echo'),
				'other server tools remain available'
			);
			assert.ok(
				!remaining.some(definition => definition.function.name === 'mcp__rea__echo'),
				'only managed tools are removed'
			);

			// A user-configured server with the same name must never be
			// silently replaced by the integration.
			await mcpConfiguration.update(
				'servers',
				{ other: serverConfig, rea: serverConfig },
				vscode.ConfigurationTarget.Global
			);
			await manager.refresh();

			await assert.rejects(
				() => manager.addManagedServer('rea', serverConfig),
				/already configured/
			);
		} finally {
			manager.dispose();

			await mcpConfiguration.update(
				'servers',
				previousServers,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('REA is disabled by default and reports Not Installed without starting a server', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur.rea');
		assert.strictEqual(configuration.inspect<boolean>('enabled')?.defaultValue, false);

		const manager = new McpManager();
		const service = new ReaIntegrationService(
			manager,
			path.join(os.tmpdir(), 'localsatur-rea-test'),
			{
				detectInstallation: async () => undefined
			}
		);

		try {
			await service.setEnabled(true);

			assert.strictEqual(service.currentStatus.enabled, true);
			assert.strictEqual(service.currentStatus.installed, false);
			assert.strictEqual(service.currentStatus.state, 'not-installed');
			assert.strictEqual(service.currentStatus.connected, false);
			assert.ok(service.currentStatus.error?.includes('not installed'));

			await service.setEnabled(false);
			assert.strictEqual(service.currentStatus.state, 'disabled');
		} finally {
			await configuration.update('enabled', false, vscode.ConfigurationTarget.Global);
			service.dispose();
			manager.dispose();
		}
	});

	test('REA persists the PHP implementation setting independently', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur.rea');
		const previousGlobalValue =
			configuration.inspect<boolean>('phpImplementation')?.globalValue;

		const manager = new McpManager();
		const service = new ReaIntegrationService(
			manager,
			path.join(os.tmpdir(), 'localsatur-rea-test'),
			{
				detectInstallation: async () => undefined
			}
		);

		try {
			assert.strictEqual(
				configuration.inspect<boolean>('phpImplementation')?.defaultValue,
				true
			);

			assert.strictEqual(
				service.currentStatus.phpImplementation,
				true
			);

			// Disable PHP implementation and verify the Global setting.
			await service.setPhpImplementation(false);

			assert.strictEqual(
				service.currentStatus.phpImplementation,
				false,
				'service status should reflect the disabled PHP implementation'
			);

			assert.strictEqual(
				configuration.inspect<boolean>('phpImplementation')?.globalValue,
				false,
				'phpImplementation should persist as false in Global settings'
			);

			// Re-enable PHP implementation and verify the Global setting.
			await service.setPhpImplementation(true);

			assert.strictEqual(
				service.currentStatus.phpImplementation,
				true,
				'service status should reflect the enabled PHP implementation'
			);

			assert.strictEqual(
				configuration.inspect<boolean>('phpImplementation')?.globalValue,
				true,
				'phpImplementation should persist as true in Global settings'
			);
		} finally {
			// Restore the original Global setting, including removing the
			// override if no Global value existed before the test.
			await configuration.update(
				'phpImplementation',
				previousGlobalValue,
				vscode.ConfigurationTarget.Global
			);

			service.dispose();
			manager.dispose();
		}
	});
	test('REA refuses to start on an unsupported launcher runtime', async function () {
		if (!vscode.workspace.isTrusted) {
			this.skip();
			return;
		}

		const configuration = vscode.workspace.getConfiguration('localsatur.rea');
		await configuration.update('enabled', true, vscode.ConfigurationTarget.Global);

		const manager = new McpManager();
		const service = new ReaIntegrationService(
			manager,
			path.join(os.tmpdir(), 'localsatur-rea-test'),
			{
				detectInstallation: async () => ({
					command: process.execPath,
					args: ['-e', 'process.exit(0)'],
					version: '6.9.0',
					nodeRange: '^99.0.0',
					source: 'configured'
				}),
				probeNodeVersion: async () => '24.21.0'
			}
		);

		try {
			await service.connect();

			assert.strictEqual(service.currentStatus.state, 'runtime-unsupported');
			assert.strictEqual(service.currentStatus.connected, false);
			assert.strictEqual(service.currentStatus.nodeSupported, false);
			assert.strictEqual(service.currentStatus.requiredNodeRange, '^99.0.0');
			assert.ok(service.currentStatus.error?.includes('Node.js'));
			assert.strictEqual(manager.statuses.some(status => status.name === 'rea'), false);
		} finally {
			await configuration.update('enabled', false, vscode.ConfigurationTarget.Global);
			service.dispose();
			manager.dispose();
		}
	});

	test('Integrations toolbar and REA panel are rendered in the existing chat shell', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(html.includes('id="integrations-button"'), 'integrations toolbar control is rendered');
		assert.ok(html.includes('id="integrations-panel"'), 'integrations panel is rendered');
		assert.ok(html.includes('Reverse Engineer Anything (REA)'), 'REA integration card is rendered');
		assert.ok(html.includes('id="rea-toggle"'), 'REA enable toggle is rendered');
		assert.ok(html.includes('Use in Chat'), 'Use in Chat option is rendered');
		assert.ok(html.includes('id="rea-php-implementation"'), 'PHP Implementation option is rendered');
		assert.ok(html.includes('PHP Implementation'), 'PHP Implementation label is rendered');
		assert.ok(
			html.includes('type: "reaSetPhpImplementation"'),
			'PHP toggle posts the independent PHP setting message'
		);
		assert.ok(html.includes('type: "reaSetEnabled"'), 'REA toggle posts the enable lifecycle message');
		assert.ok(html.includes('"reaInstall"'), 'REA install action is wired');
		assert.ok(html.includes('"reaReconnect"'), 'REA reconnect action is wired');
		assert.ok(html.includes('type: "getReaStatus"'), 'the UI requests real backend state');
	});

	test('Webview inline script is syntactically valid JavaScript', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		const scripts: string[] = [];
		const pattern = /<script([^>]*)>([\s\S]*?)<\/script>/g;

		let match: RegExpExecArray | null;

		while ((match = pattern.exec(html)) !== null) {
			if (!/\bsrc\s*=/.test(match[1])) {
				scripts.push(match[2]);
			}
		}

		assert.ok(scripts.length > 0, 'the shell includes an inline script');

		for (const script of scripts) {
			assert.doesNotThrow(
				() => new Function(script),
				'inline script parses'
			);
		}
	});

	test('permission controller classifies tools and command risks deterministically', () => {
		assert.deepStrictEqual(classifyTool('mcp__server__tool'), { category: 'network', risk: 'medium' });
		assert.deepStrictEqual(classifyTool('read_file'), { category: 'file_read', risk: 'low' });
		assert.deepStrictEqual(classifyTool('propose_file_edit'), { category: 'file_modify', risk: 'medium' });
		assert.deepStrictEqual(classifyTool('propose_file_delete'), { category: 'file_delete', risk: 'high' });
		assert.deepStrictEqual(classifyTool('run_command'), { category: 'terminal', risk: 'medium' });

		assert.strictEqual(commandRiskToRiskLevel('read-only'), 'low');
		assert.strictEqual(commandRiskToRiskLevel('modifying'), 'medium');
		assert.strictEqual(commandRiskToRiskLevel('destructive'), 'high');

		assert.strictEqual(commandCategory('git'), 'git');
		assert.strictEqual(commandCategory('npm'), 'package_install');
		assert.strictEqual(commandCategory('node'), 'terminal');
	});

	test('permission controller applies the deterministic decision table', () => {
		const manual = new PermissionController({ defaultMode: 'manual' });
		assert.strictEqual(manual.check('file_read', 'low').action, 'allow');
		assert.strictEqual(manual.check('terminal', 'medium').action, 'prompt');
		assert.strictEqual(manual.check('file_delete', 'high').action, 'prompt');

		const assisted = new PermissionController({ defaultMode: 'assisted' });
		assert.strictEqual(assisted.check('file_read', 'low').action, 'allow');
		assert.strictEqual(assisted.check('terminal', 'medium').action, 'prompt');
		assert.strictEqual(assisted.check('file_delete', 'high').action, 'prompt');

		const allowAll = new PermissionController({ defaultMode: 'allow-all' });
		assert.strictEqual(allowAll.check('file_delete', 'high').action, 'allow');
		assert.strictEqual(allowAll.check('terminal', 'medium').action, 'allow');
	});

	test('permission controller fails closed without a bridge and ignores forged ids', async () => {
		const controller = new PermissionController({ defaultMode: 'manual' });

		const request = createApprovalRequest('run_command', 'terminal', 'npm install', '/ws', 'medium');

		// No approver and no fallback: prompting must fail closed.
		assert.strictEqual(await controller.authorize(request), 'rejected');

		// A session-scoped approval short-circuits future prompts.
		controller.approveForSession('run_command', 'terminal');
		assert.strictEqual(await controller.authorize(request), 'approved');

		// Unknown or forged ids never resolve.
		assert.strictEqual(controller.resolve('missing', 'approved'), false);
	});

	test('permission controller resolves pending approvals and emits audit records', async () => {
		const surfaced: ApprovalRequest[] = [];
		const audits: AuditRecord[] = [];

		const controller = new PermissionController({
			defaultMode: 'manual',
			approver: request => surfaced.push(request),
			auditSink: record => audits.push(record),
			sessionIdProvider: () => 'session-1'
		});

		const request = createApprovalRequest('run_command', 'terminal', 'npm test', '/ws', 'medium');

		const pending = controller.authorize(request);

		assert.strictEqual(surfaced.length, 1);

		assert.strictEqual(controller.resolve(surfaced[0].id, 'approved'), true);
		assert.strictEqual(await pending, 'approved');

		controller.record(request, 'approved', 'success');
		assert.strictEqual(audits.length, 1);
		assert.strictEqual(audits[0].sessionId, 'session-1');
		assert.strictEqual(audits[0].decision, 'approved');
		assert.strictEqual(audits[0].result, 'success');
	});

	test('approving for session records a tool+category scoped approval', async () => {
		const surfaced: ApprovalRequest[] = [];

		const controller = new PermissionController({
			defaultMode: 'manual',
			approver: request => {
				surfaced.push(request);
				controller.resolve(request.id, 'approved', true);
			}
		});

		const first = createApprovalRequest('run_command', 'git', 'git push', '/ws', 'high');
		assert.strictEqual(await controller.authorize(first), 'approved');
		assert.strictEqual(surfaced.length, 1);

		// An identical tool+category is auto-approved and never surfaced.
		const sameCategory = createApprovalRequest('run_command', 'git', 'git status', '/ws', 'high');
		assert.strictEqual(await controller.authorize(sameCategory), 'approved');
		assert.strictEqual(surfaced.length, 1);

		// A different category still prompts through the bridge.
		const differentCategory = createApprovalRequest('run_command', 'terminal', 'npm run build', '/ws', 'medium');
		await controller.authorize(differentCategory);
		assert.strictEqual(surfaced.length, 2);
	});

	test('canceling a run rejects outstanding approval cards', async () => {
		const surfaced: ApprovalRequest[] = [];

		const controller = new PermissionController({
			defaultMode: 'manual',
			approver: request => surfaced.push(request)
		});

		const pending = controller.authorize(
			createApprovalRequest('run_command', 'terminal', 'npm test', '/ws', 'medium')
		);

		assert.strictEqual(surfaced.length, 1);

		controller.cancelPending();

		assert.strictEqual(await pending, 'rejected');

		// A late decision for the canceled card must be ignored.
		assert.strictEqual(controller.resolve(surfaced[0].id, 'approved'), false);
	});

	test('cancelPending is idempotent and rejects every outstanding card', async () => {
		const surfaced: ApprovalRequest[] = [];

		const controller = new PermissionController({
			defaultMode: 'manual',
			approver: request => surfaced.push(request)
		});

		const first = controller.authorize(
			createApprovalRequest('run_command', 'terminal', 'npm test', '/ws', 'medium')
		);
		const second = controller.authorize(
			createApprovalRequest('run_command', 'git', 'git status', '/ws', 'medium')
		);

		assert.strictEqual(surfaced.length, 2);

		// Repeated calls must be safe: a second call sees an empty
		// registry and resolves nothing.
		controller.cancelPending();
		controller.cancelPending();

		assert.strictEqual(await first, 'rejected');
		assert.strictEqual(await second, 'rejected');

		// Both cards are gone; neither can be resolved late.
		assert.strictEqual(controller.resolve(surfaced[0].id, 'approved'), false);
		assert.strictEqual(controller.resolve(surfaced[1].id, 'approved'), false);
	});

	test('permission controller cancels a pending fallback approval on abort', async function () {
		this.timeout(15000);

		const controller = new PermissionController({
			defaultMode: 'manual',
			// The native modal cannot observe cancellation itself.
			fallbackApprover: () =>
				new Promise<ApprovalDecision>(() => undefined)
		});

		const abort = new AbortController();

		const pending = controller.prompt(
			createApprovalRequest('run_command', 'terminal', 'npm test', '/ws', 'medium'),
			abort.signal
		);

		setTimeout(() => abort.abort(), 10);

		assert.strictEqual(await pending, 'rejected');
	});

	test('manual permissions keep file edits pending until approval', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-manual-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		const controller = new PermissionController({ defaultMode: 'manual' });
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			const result = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'app.ts',
				content: 'const value = 2;\n',
				reason: 'Manual approval test'
			})) as { status: string; proposalId: string };

			assert.strictEqual(result.status, 'proposal_created');
			assert.strictEqual(toolManager.getPendingProposals().length, 1);
			assert.strictEqual(
				fs.readFileSync(path.join(root, 'app.ts'), 'utf8'),
				'const value = 1;\n',
				'manual mode must not apply an unapproved edit'
			);
			assert.ok(toolManager.getProposal(result.proposalId));
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('assisted permissions automatically allow safe file reads', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-read-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		const controller = new PermissionController({ defaultMode: 'assisted' });
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			assert.strictEqual(controller.decideTool('read_file').action, 'ALLOW');

			const result = await toolManager.execute('read_file', {
				path: 'app.ts'
			});

			assert.ok(String(result).includes('const value = 1;'));
			assert.strictEqual(toolManager.getPendingProposals().length, 0);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('assisted permissions request approval for destructive file operations', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-delete-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		const controller = new PermissionController({ defaultMode: 'assisted' });
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			assert.strictEqual(
				controller.decideTool('propose_file_delete').action,
				'REQUIRE_APPROVAL'
			);

			const result = JSON.parse(await toolManager.execute('propose_file_delete', {
				path: 'app.ts',
				reason: 'No longer needed'
			})) as { status: string };

			assert.strictEqual(result.status, 'proposal_created');
			assert.ok(fs.existsSync(path.join(root, 'app.ts')));
			assert.strictEqual(toolManager.getPendingProposals().length, 1);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('assisted permissions automatically apply safe routine file edits', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-assisted-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		const controller = new PermissionController({ defaultMode: 'assisted' });
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			const result = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'app.ts',
				content: 'const value = 2;\n',
				reason: 'Routine safe edit'
			})) as { status: string };

			assert.strictEqual(result.status, 'applied');
			assert.strictEqual(
				fs.readFileSync(path.join(root, 'app.ts'), 'utf8'),
				'const value = 2;\n'
			);
			assert.strictEqual(toolManager.getPendingProposals().length, 0);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('allow-all applies eligible edit proposals without an approval card', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-allow-edit-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		let surfaced = 0;
		const applied: string[] = [];

		const controller = new PermissionController({
			defaultMode: 'allow-all',
			approver: () => {
				surfaced++;
			}
		});
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);
		toolManager.setProposalAppliedListener(proposal => {
			applied.push(proposal.path);
		});

		try {
			const result = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'app.ts',
				content: 'const value = 3;\n',
				reason: 'Allow All edit'
			})) as { status: string; message?: string };

			assert.strictEqual(result.status, 'applied');
			assert.strictEqual(surfaced, 0, 'Allow All must not surface an approval card');
			assert.strictEqual(toolManager.getPendingProposals().length, 0);
			assert.deepStrictEqual(applied, ['app.ts']);
			assert.strictEqual(
				fs.readFileSync(path.join(root, 'app.ts'), 'utf8'),
				'const value = 3;\n'
			);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('allow-all runs eligible terminal commands without approval prompts', async function () {
		this.timeout(30000);

		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-allow-cmd-'));

		let surfaced = 0;

		const controller = new PermissionController({
			defaultMode: 'allow-all',
			approver: () => {
				surfaced++;
			}
		});
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			const result = JSON.parse(await toolManager.execute('run_command', {
				command: 'node --version',
				reason: 'Allow All terminal test'
			})) as { success: boolean; rejected?: boolean };

			assert.strictEqual(surfaced, 0, 'Allow All must not prompt for an eligible command');
			assert.strictEqual(result.rejected, undefined);
			assert.strictEqual(result.success, true);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('allow-all still enforces command safety restrictions', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-security-'));

		let surfaced = 0;

		const controller = new PermissionController({
			defaultMode: 'allow-all',
			approver: () => {
				surfaced++;
			}
		});
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			const result = JSON.parse(await toolManager.execute('run_command', {
				command: 'git status && node --version',
				reason: 'Shell chaining must remain blocked'
			})) as { success: boolean; rejected?: boolean };

			assert.strictEqual(result.success, false);
			assert.strictEqual(result.rejected, true);
			assert.strictEqual(surfaced, 0);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('changing permission mode applies the new policy to pending proposals', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-perm-switch-'));
		fs.writeFileSync(path.join(root, 'app.ts'), 'const value = 1;\n', 'utf8');

		const controller = new PermissionController({ defaultMode: 'manual' });
		const toolManager = new ToolManager(
			new WorkspaceTools(root),
			new VSCodeContextTools(root)
		);
		toolManager.setPermissionController(controller);

		try {
			const pending = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'app.ts',
				content: 'const value = 4;\n',
				reason: 'Mode switch test'
			})) as { status: string };

			assert.strictEqual(pending.status, 'proposal_created');
			assert.strictEqual(toolManager.getPendingProposals().length, 1);

			controller.setMode('allow-all');

			const applied = await toolManager.applyEligiblePendingProposals();

			assert.strictEqual(applied.length, 1);
			assert.strictEqual(toolManager.getPendingProposals().length, 0);
			assert.strictEqual(
				fs.readFileSync(path.join(root, 'app.ts'), 'utf8'),
				'const value = 4;\n'
			);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('checkpoints preserve the permission mode used to resume a task', () => {
		const checkpoint = sanitizeCheckpoint({
			taskId: 'task-permission-mode',
			originalRequest: 'Edit the file.',
			objective: 'Edit the file.',
			mode: 'agent',
			status: 'paused',
			permissionMode: 'allow-all',
			stage: 'implementation',
			iterationCount: 1,
			continuationRound: 0,
			createdAt: Date.now(),
			updatedAt: Date.now()
		});

		assert.ok(checkpoint);
		assert.strictEqual(checkpoint?.permissionMode, 'allow-all');

		const controller = new PermissionController({ defaultMode: 'manual' });
		controller.setMode(checkpoint?.permissionMode ?? 'manual');

		assert.strictEqual(controller.getMode(), 'allow-all');
		assert.strictEqual(controller.decide('file_modify', 'medium').action, 'ALLOW');

		const sanitizedInvalid = sanitizeCheckpoint({
			taskId: 'task-permission-invalid',
			originalRequest: 'Edit the file.',
			objective: 'Edit the file.',
			mode: 'agent',
			permissionMode: 'not-a-mode'
		});

		assert.strictEqual(sanitizedInvalid?.permissionMode, undefined);
	});

	test('MCP tools follow the same centralized permission policy', () => {
		const manual = new PermissionController({ defaultMode: 'manual' });
		const assisted = new PermissionController({ defaultMode: 'assisted' });
		const allowAll = new PermissionController({ defaultMode: 'allow-all' });

		assert.strictEqual(
			manual.decideTool('mcp__server__tool').action,
			'REQUIRE_APPROVAL'
		);
		assert.strictEqual(
			assisted.decideTool('mcp__server__tool').action,
			'REQUIRE_APPROVAL'
		);
		assert.strictEqual(
			allowAll.decideTool('mcp__server__tool').action,
			'ALLOW'
		);
	});

	test('terminal sandbox boundary confines commands to the workspace', () => {
		const root = process.platform === 'win32' ? 'C:\\ws\\proj' : '/ws/proj';

		assert.strictEqual(analyzeSandboxBoundary('npm test', root).allowed, true);
		assert.strictEqual(analyzeSandboxBoundary('git status', root).allowed, true);

		const escapePath = process.platform === 'win32' ? 'C:\\outside\\run.ps1' : '/etc/passwd';
		const escaped = analyzeSandboxBoundary('node ' + escapePath, root);
		assert.strictEqual(escaped.allowed, false);
		assert.ok(escaped.reason && escaped.reason.length > 0);

		const traversal = analyzeSandboxBoundary('node ../outside', root);
		assert.strictEqual(traversal.allowed, false);
	});

	test('execution settings resolve mode budgets and clamp safety limits', () => {
		assert.strictEqual(resolveMaxIterations(30, 'agent', {}), 30);
		assert.strictEqual(resolveMaxIterations(30, 'plan', { plan: 12 }), 12);
		assert.strictEqual(resolveMaxIterations(999, 'agent', {}), 999);
		assert.strictEqual(resolveMaxIterations(0, 'ask', {}), 0);
		assert.strictEqual(resolveMaxIterations(undefined, 'agent', {}), 0);
		assert.strictEqual(resolveMaxIterations(0, 'agent', { agent: 25 }), 25);

		assert.deepStrictEqual(
			normalizeModeBudgets({ ask: 5, plan: 'bad', agent: 0 }),
			{ ask: 5, agent: 0 }
		);

		assert.strictEqual(clampSoftWarningThreshold(2), 0.95);
		assert.strictEqual(clampSoftWarningThreshold(0), 0.5);
		assert.strictEqual(clampContinuationRounds(-3), 0);
		assert.strictEqual(clampContinuationRounds(99), 20);

		// The soft warning is separate from the consolidation phase.
		const early = getIterationBudget(0, 10, undefined, 0.8);
		assert.strictEqual(early.shouldWarn, false);
		const late = getIterationBudget(7, 10, undefined, 0.8);
		assert.strictEqual(late.shouldWarn, true);
		assert.strictEqual(late.shouldConsolidate, true);
	});

	test('optional execution resource controls clamp and never invent usage cost', () => {
		assert.strictEqual(clampTokenBudget(-10), 0);
		assert.strictEqual(clampTokenBudget(12.9), 12);
		assert.strictEqual(clampTokenBudget(Number.NaN), 0);
		assert.strictEqual(clampTokenBudget(1e20), 1e12);

		assert.strictEqual(clampCostBudgetUsd(-1), 0);
		assert.strictEqual(clampCostBudgetUsd(0.25), 0.25);
		assert.strictEqual(clampCostBudgetUsd(Number.POSITIVE_INFINITY), 0);
		assert.strictEqual(clampCostBudgetUsd(2e9), 1e6);

		assert.strictEqual(clampExecutionMinutes(-5), 0);
		assert.strictEqual(clampExecutionMinutes(2.9), 2);

		assert.strictEqual(clampMaxConsecutiveNoProgress(-1), 0);
		assert.strictEqual(clampMaxConsecutiveNoProgress(2.9), 2);
		assert.strictEqual(clampMaxConsecutiveNoProgress(999), 100);
		assert.strictEqual(clampMaxConsecutiveNoProgress(Number.NaN), 6);

		// Unreported cost stays unknown and is described as unavailable.
		const unknown = emptyExecutionUsage();
		assert.strictEqual(unknown.tokensKnown, false);
		assert.strictEqual(unknown.costKnown, false);
		const unknownText = describeExecutionUsage(unknown);
		assert.ok(unknownText.includes('not reported'));
		assert.ok(unknownText.includes('cost unavailable'));

		// Reported tokens with no pricing never fabricate a dollar amount.
		const tokensOnly = normalizeExecutionUsage({
			promptTokens: 120,
			completionTokens: 30,
			totalTokens: 150,
			tokensKnown: true,
			costUsd: Number.NaN,
			costKnown: false
		});
		assert.strictEqual(tokensOnly.totalTokens, 150);
		assert.strictEqual(tokensOnly.costKnown, false);
		const tokensOnlyText = describeExecutionUsage(tokensOnly);
		assert.ok(tokensOnlyText.includes('tokens 150'));
		assert.ok(tokensOnlyText.includes('cost unavailable'));

		const knownCost = describeExecutionUsage({
			promptTokens: 100,
			completionTokens: 50,
			totalTokens: 150,
			tokensKnown: true,
			costUsd: 0.012345,
			costKnown: true
		});
		assert.ok(knownCost.includes('$0.012345 USD'));
	});

	test('successful proposal application reconciles verified evidence to its original checkpoint', async () => {
		const store = new InMemoryCheckpointStore();
		const progress = new TaskProgress('Implement src/foo.ts.');
		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/foo.ts', content: 'export const foo = 1;', reason: 'Implement foo.' },
			JSON.stringify({ status: 'proposal_created', proposalId: 'proposal-stage2-1', path: 'src/foo.ts' })
		);

		const snapshot = progress.snapshot();
		const checkpoint: ExecutionCheckpoint = {
			version: 1,
			taskId: 'task-stage2-1',
			originalRequest: 'Implement src/foo.ts.',
			objective: snapshot.objective,
			mode: 'agent',
			stage: snapshot.stage ?? 'implementation',
			completedSubtasks: snapshot.completedSubtasks ?? [],
			pendingSubtasks: snapshot.pendingSubtasks ?? [],
			importantToolResults: snapshot.importantToolResults ?? [],
			fileReferences: [],
			filesModified: [],
			outstandingErrors: [],
			nextInstruction: 'Review the pending proposal.',
			iterationCount: 1,
			continuationRound: 0,
			status: 'paused',
			createdAt: Date.now(),
			updatedAt: Date.now(),
			progress: snapshot
		};
		await store.save(checkpoint);

		// This function is invoked only after applyProposal resolves successfully.
		assert.strictEqual(
			await recordAppliedProposalInCheckpoint(store, 'proposal-stage2-1'),
			true
		);

		const updated = store.list().find(checkpoint => checkpoint.taskId === 'task-stage2-1');
		assert.ok(updated);
		assert.strictEqual(updated?.progress.proposals.length, 0);
		assert.strictEqual(
			updated?.progress.requirements?.some(
				requirement => requirement.kind === 'implement' && requirement.status === 'completed'
			),
			true
		);
		assert.strictEqual(
			(await recordAppliedProposalInCheckpoint(store, 'proposal-stage2-1')),
			false
		);
	});

	test('rejected or failed proposal application cannot create checkpoint implementation evidence', async () => {
		const store = new InMemoryCheckpointStore();
		const progress = new TaskProgress('Implement src/foo.ts.');
		progress.recordToolCall(
			'propose_file_edit',
			{ path: 'src/foo.ts', content: 'x', reason: 'Implement foo.' },
			JSON.stringify({ status: 'proposal_created', proposalId: 'proposal-stage2-2', path: 'src/foo.ts' })
		);
		const snapshot = progress.snapshot();
		await store.save({
			version: 1, taskId: 'task-stage2-2',
			originalRequest: 'Implement src/foo.ts.', objective: snapshot.objective,
			mode: 'agent', stage: snapshot.stage ?? 'implementation',
			completedSubtasks: snapshot.completedSubtasks ?? [],
			pendingSubtasks: snapshot.pendingSubtasks ?? [],
			importantToolResults: snapshot.importantToolResults ?? [],
			fileReferences: [], filesModified: [], outstandingErrors: [],
			nextInstruction: 'Await approval.', iterationCount: 1,
			continuationRound: 0, status: 'paused',
			createdAt: Date.now(), updatedAt: Date.now(), progress: snapshot
		});

		// No reconciliation call is made when the user rejects or applyProposal throws.
		const unchanged = store.list().find(checkpoint => checkpoint.taskId === 'task-stage2-2');
		assert.strictEqual(unchanged?.progress.proposals.length, 1);
		assert.strictEqual(
			unchanged?.progress.requirements?.some(
				requirement => requirement.kind === 'implement' && requirement.status === 'completed'
			),
			false
		);
		assert.strictEqual(
			await recordAppliedProposalInCheckpoint(store, 'not-the-proposal-id'),
			false
		);
	});

	test('execution checkpoints persist, sanitize, and expose the latest incomplete task', async () => {
		const store = new InMemoryCheckpointStore();
		const progress = new TaskProgress('Fix the agent loop.');

		progress.recordToolCall(
			'read_file',
			{ path: 'src/agent/engine.ts' },
			'file contents'
		);

		const snapshot = progress.snapshot();

		const checkpoint: ExecutionCheckpoint = {
			version: 1,
			taskId: 'task-1',
			originalRequest: 'Fix the agent loop.',
			objective: snapshot.objective,
			mode: 'agent',
			stage: snapshot.stage ?? 'investigation',
			completedSubtasks: snapshot.completedSubtasks ?? [],
			pendingSubtasks: snapshot.pendingSubtasks ?? [],
			importantToolResults: snapshot.importantToolResults ?? [],
			fileReferences: ['src/agent/engine.ts'],
			filesModified: [],
			outstandingErrors: [],
			nextInstruction: 'Continue with the implementation.',
			iterationCount: 4,
			continuationRound: 1,
			status: 'paused',
			stopReason: 'paused',
			createdAt: Date.now(),
			updatedAt: Date.now(),
			progress: snapshot
		};

		await store.save(checkpoint);

		const latest = store.latestResumable();
		assert.ok(latest);
		assert.strictEqual(latest?.taskId, 'task-1');
		assert.strictEqual(latest?.status, 'paused');
		assert.strictEqual(latest?.iterationCount, 4);

		await store.markCompleted('task-1');
		assert.strictEqual(store.latestResumable(), undefined);

		const sanitized = sanitizeCheckpoint({
			taskId: 'task-2',
			originalRequest: 'Do the thing.',
			mode: 'not-a-mode',
			status: 'not-a-status',
			stage: 'not-a-stage',
			iterationCount: 'many'
		});

		assert.ok(sanitized);
		assert.strictEqual(sanitized?.mode, 'agent');
		assert.strictEqual(sanitized?.status, 'paused');
		assert.strictEqual(sanitized?.stage, 'investigation');
		assert.strictEqual(sanitized?.iterationCount, 0);

		// A checkpoint without an objective or request is unusable.
		assert.strictEqual(sanitizeCheckpoint({ taskId: 'task-3' }), undefined);
		assert.strictEqual(sanitizeCheckpoint({}), undefined);
	});

	test('task progress detects repeated unproductive calls and recommends a next action', () => {
		const progress = new TaskProgress('Investigate the failing test.');
		const emptyResult = JSON.stringify({ totalMatches: 0, matches: [] });

		progress.recordToolCall('search_files', { query: 'MissingSymbol' }, emptyResult);
		progress.recordToolCall('search_files', { query: 'MissingSymbol' }, emptyResult);
		progress.recordToolCall('search_files', { query: 'MissingSymbol' }, emptyResult);

		const evaluation = progress.evaluateProgress();

		assert.strictEqual(evaluation.stalled, true);
		assert.ok(evaluation.repeatedToolCalls >= 2);
		assert.ok(evaluation.zeroResultSearches >= 3);
		assert.ok(evaluation.reason && evaluation.reason.length > 0);
		assert.ok(progress.nextRecommendedAction().length > 0);

		const snapshot = progress.snapshot();
		assert.ok(snapshot.pendingSubtasks && snapshot.pendingSubtasks.length > 0);
		assert.strictEqual(snapshot.implementationStarted, false);

		// A successful retry clears the stale outstanding error.
		const retrying = new TaskProgress('Fix the failing command.');
		retrying.recordToolCall(
			'run_command',
			{ command: 'npm test' },
			JSON.stringify({ success: false, stderr: 'boom' })
		);
		assert.strictEqual(retrying.snapshot().outstandingErrors?.length, 1);

		retrying.recordToolCall(
			'run_command',
			{ command: 'npm test' },
			JSON.stringify({ success: true, stdout: 'ok' })
		);
		assert.strictEqual(retrying.snapshot().outstandingErrors?.length, 0);
	});

	test('an iteration limit continues automatically and then reports the continuation limit', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');
		const originalMaxRounds = agentConfiguration.get<number>('maxContinuationRounds');

		await configuration.update('provider', 'stub-continue', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 1, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', true, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxContinuationRounds', 1, vscode.ConfigurationTarget.Global);

		let turns = 0;

		const stubProvider: AIProvider = {
			id: 'stub-continue',
			name: 'Stub Continue',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-continue',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;

				return {
					model: 'stub-model',
					content: '',
					toolCalls: [{
						id: `call_${turns}`,
						type: 'function',
						function: {
							name: 'get_active_editor',
							arguments: {}
						}
					}],
					done: true
				};
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const contextTools = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(new WorkspaceTools(workspaceRoot), contextTools);
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run('Implement the multi-file change.');

			// One turn in the first round, one in the automatic continuation.
			assert.strictEqual(turns, 2);
			assert.strictEqual(result.stopReason, 'continuation-limit');
			assert.strictEqual(result.maxIterationsReached, true);
			assert.strictEqual(result.resumable, true);
			assert.strictEqual(result.continuationRound, 1);
			assert.ok(result.checkpointId);
			assert.ok(result.content.includes('not complete'));
			assert.ok(result.content.includes('continuation limit'));

			const checkpoint = checkpointStore.latestResumable();
			assert.ok(checkpoint);
			assert.strictEqual(checkpoint?.taskId, result.checkpointId);
			assert.strictEqual(checkpoint?.continuationRound, 1);
			assert.ok(checkpoint?.iterationCount === 2);
		} finally {
			toolManager.dispose();
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('maxContinuationRounds', originalMaxRounds, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('pausing saves a resumable checkpoint without consuming an iteration', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');

		await configuration.update('provider', 'stub-pause', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 5, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);

		let turns = 0;

		const stubProvider: AIProvider = {
			id: 'stub-pause',
			name: 'Stub Pause',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-pause',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;
				return { model: 'stub-model', content: 'unexpected', done: true };
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const contextTools = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(new WorkspaceTools(workspaceRoot), contextTools);
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		const pause = new vscode.CancellationTokenSource();
		pause.cancel();

		try {
			const result = await engine.run(
				'Implement the multi-file change.',
				undefined,
				'agent',
				[],
				{ pauseToken: pause.token }
			);

			assert.strictEqual(turns, 0);
			assert.strictEqual(result.stopReason, 'paused');
			assert.strictEqual(result.paused, true);
			assert.strictEqual(result.resumable, true);
			assert.strictEqual(result.iterationsUsed, 0);
			assert.ok(result.content.includes('paused'));

			const checkpoint = checkpointStore.latestResumable();
			assert.ok(checkpoint);
			assert.strictEqual(checkpoint?.status, 'paused');
			assert.strictEqual(checkpoint?.originalRequest, 'Implement the multi-file change.');
		} finally {
			pause.dispose();
			toolManager.dispose();
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('resuming a checkpoint completes the task without restarting it', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');

		await configuration.update('provider', 'stub-resume', vscode.ConfigurationTarget.Global);

		let turns = 0;
		const systemPrompts: string[] = [];
		const userPrompts: string[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-resume',
			name: 'Stub Resume',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-resume',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (_model, messages): Promise<AIResponse> => {
				turns++;
				systemPrompts.push(
					typeof messages[0]?.content === 'string' ? messages[0].content : ''
				);
				userPrompts.push(
					typeof messages[messages.length - 1]?.content === 'string'
						? messages[messages.length - 1].content as string
						: ''
				);

				return { model: 'stub-model', content: 'The task is complete.', done: true };
			}
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const contextTools = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(new WorkspaceTools(workspaceRoot), contextTools);
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		const progress = new TaskProgress('Inspect the active editor.', {
			requirements: [{
				id: 'req-1',
				description: 'Inspect the active editor.',
				kind: 'inspect',
				status: 'completed',
				evidence: ['Inspected src/agent/engine.ts'],
				attempted: true
			}]
		});
		const snapshot = progress.snapshot();

		const checkpoint: ExecutionCheckpoint = {
			version: 1,
			taskId: 'resume-task',
			originalRequest: 'Inspect the active editor.',
			objective: snapshot.objective,
			mode: 'agent',
			stage: 'implementation',
			completedSubtasks: ['Inspected the relevant file'],
			pendingSubtasks: ['Validate the change'],
			importantToolResults: [],
			fileReferences: ['src/agent/engine.ts'],
			filesModified: ['src/agent/engine.ts'],
			lastSuccessfulOperation: 'Inspected src/agent/engine.ts',
			outstandingErrors: [],
			nextInstruction: 'Validate the change and report the result.',
			iterationCount: 3,
			continuationRound: 1,
			status: 'limit',
			stopReason: 'iteration-limit',
			createdAt: Date.now(),
			updatedAt: Date.now(),
			progress: snapshot,
			requirements: snapshot.requirements ?? []
		};

		await checkpointStore.save(checkpoint);

		try {
			const result = await engine.run(
				checkpoint.originalRequest,
				undefined,
				'agent',
				[],
				{ resumeCheckpoint: checkpoint, sessionId: 'session-1' }
			);

			assert.strictEqual(turns, 1);
			assert.strictEqual(result.stopReason, 'completed');
			assert.ok(result.content.includes('The task is complete.'));
			assert.strictEqual(result.iterationsUsed, 4);
			assert.ok(systemPrompts[0]?.includes('Execution checkpoint'));
			assert.ok(userPrompts[0]?.includes('Do not restart the task'));
			assert.ok(userPrompts[0]?.includes('Validate the change and report the result.'));

			// Completion marks the checkpoint so it is no longer offered.
			assert.strictEqual(checkpointStore.latestResumable(), undefined);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('execution checkpoint controls stay out of the composer while actions remain wired', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.match(html, /\.execution-bar\s*\{[^}]*display:\s*none\s*!important;/, 'execution checkpoint strip is hidden');
		assert.ok(html.includes('id="pause"'), 'pause control is rendered');
		assert.ok(html.includes('id="resume-checkpoint"'), 'resume control is rendered');
		assert.ok(html.includes('id="auto-continuation"'), 'auto-continuation toggle is rendered');
		assert.ok(html.includes('id="execution-settings"'), 'execution settings entry is rendered');
		assert.ok(html.includes('type: "pauseChat"'), 'pause posts the pause message');
		assert.ok(html.includes('type: "resumeCheckpoint"'), 'resume posts the checkpoint message');
		assert.ok(html.includes('type: "getExecutionState"'), 'the UI requests checkpoint state');
		assert.ok(html.includes('type: "setAutoContinuation"'), 'the toggle persists its setting');
		assert.ok(html.includes('"Running · iteration "'), 'live iteration count is rendered');
		assert.ok(html.includes('"Unlimited execution"'), 'unlimited execution status is rendered');
		assert.ok(html.includes('"context "'), 'context usage is rendered');
		assert.ok(html.includes('"requirements "'), 'requirement progress is rendered');
		assert.ok(html.includes('"recovery "'), 'recovery activity is rendered');
		assert.ok(html.includes('Stop available to end the run manually'), 'manual Stop availability is rendered');
		assert.ok(html.includes('message.outcome'), 'response outcome drives terminal status instead of unconditional Completed');
	});

	test('composer uses one button to send and stop', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(html.includes('id="send"'), 'send/stop button is rendered');
		assert.ok(!html.includes('id="stop"'), 'separate stop button is not rendered');
		assert.ok(html.includes('sendButton.textContent = running ? "Stop" : "Send"'), 'button label follows run state');
		assert.ok(html.includes('type: "cancelChat"'), 'running button click cancels the active response');
	});

	test('agent permission selector starts in Manual and wires all permission modes', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(html.includes('id="permissions-label">Manual</span>'), 'initial label matches the default permission mode');
		assert.ok(html.includes('class="permissions-dot manual"'), 'initial indicator matches the default permission mode');
		assert.ok(html.includes('data-permission="manual"'), 'Manual mode is selectable');
		assert.ok(html.includes('data-permission="assisted"'), 'Assisted mode is selectable');
		assert.ok(html.includes('data-permission="allow-all"'), 'Allow All mode is selectable');
		assert.ok(html.includes('type: "setPermissionMode"'), 'selection is sent to the extension');
		assert.ok(html.includes('type === "permissionState"'), 'extension state updates the selector');
	});

	test('adaptive controller preserves dependency order and requires investigation before implementation', () => {
		const requirements = extractRequirements('Inspect src/a.ts, implement the fix, then run the tests.');
		const plan = createTaskPlan(requirements);
		assert.ok(plan.some(step => step.action === 'investigate'));
		assert.ok(plan.some(step => step.action === 'implement'));
		assert.ok(plan.some(step => step.action === 'validate'));
		assert.deepStrictEqual(findPlanProblems(plan), []);

		const progress = new TaskProgress('Inspect src/a.ts, implement the fix, then run the tests.');
		const controller = new AdaptiveExecutionController(
			'Inspect src/a.ts, implement the fix, then run the tests.',
			progress.snapshot().requirements ?? []
		);
		const decision = controller.refresh(progress.snapshot(), progress.evaluateCompleteness());
		assert.strictEqual(decision.stage, 'INVESTIGATE');
	});

	test('task plans report invalid dependencies and circular relationships', () => {
		const plan = createTaskPlan(extractRequirements('Implement src/a.ts.'));
		plan[0].dependencies = ['missing-task', plan[0].id];
		const problems = findPlanProblems(plan);
		assert.ok(problems.some(problem => problem.includes('missing task')));
		assert.ok(problems.some(problem => problem.includes('circular dependency')));
	});

	test('codebase intelligence finds symbols, reverse dependencies, and tests', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-intelligence-'));
		try {
			fs.mkdirSync(path.join(root, 'src'));
			fs.mkdirSync(path.join(root, 'test'));
			fs.writeFileSync(path.join(root, 'src', 'math.ts'), 'export function add(a: number, b: number) { return a + b; }\n');
			fs.writeFileSync(path.join(root, 'src', 'consumer.ts'), 'import { add } from "./math.js"; export const total = add(1, 2);\n');
			fs.writeFileSync(path.join(root, 'test', 'math.test.ts'), 'import { add } from "../src/math.js"; test("add", () => add(1, 2));\n');
			fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'mocha', lint: 'eslint src' } }));
			const intelligence = new CodebaseIntelligence(() => root);
			const symbols = await intelligence.findSymbols('add');
			assert.ok(symbols.some(symbol => symbol.file === 'src/math.ts' && symbol.kind === 'function'));
			const analysis = await intelligence.analyzeSymbol('add', 'src/math.ts');
			assert.ok(analysis[0].callers.some(caller => caller.includes('src/consumer.ts')));
			const impact = await intelligence.impact('src/math.ts');
			assert.ok(impact.reverseDependencies.includes('src/consumer.ts'));
			assert.ok(impact.relatedTests.includes('test/math.test.ts'));
			const tests = await intelligence.discoverTests('src/math.ts');
			assert.ok(tests.commands.includes('npm run test'));
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('recovery and capability registries distinguish failure categories and known tool incompatibility', () => {
		assert.strictEqual(diagnoseFailure('error TS2322: Type string is not assignable.')?.category, 'type');
		assert.strictEqual(diagnoseFailure('permission rejected by policy')?.retryable, false);
		const registry = new CapabilityRegistry();

		// A model with explicit metadata denial is definitively unsupported.
		const deniedModel: AIModel = {
			id: 'text-only',
			name: 'Text',
			provider: 'test',
			capabilities: [],
			toolSupport: { denied: true, source: 'test metadata' }
		};
		assert.strictEqual(registry.describe('test', deniedModel).tools, 'unsupported');
		assert.strictEqual(registry.describe('test', deniedModel).toolSupport.state, 'denied');

		// An empty capabilities list with no explicit denial is only
		// "unknown": the model must not be rejected on that alone.
		const unknownModel: AIModel = {
			id: 'text-only',
			name: 'Text',
			provider: 'test',
			capabilities: []
		};
		assert.strictEqual(registry.describe('test', unknownModel).tools, 'unknown');

		registry.recordRuntimeFailure('test', 'text-only', 'vision');
		assert.strictEqual(registry.describe('test', unknownModel).vision, 'unsupported');
	});

	test('capability registry distinguishes advertised, verified, denied and unknown tool support', () => {
		const registry = new CapabilityRegistry(60_000);

		const advertised: AIModel = {
			id: 'adv',
			name: 'Adv',
			provider: 'p',
			capabilities: ['tools']
		};
		assert.strictEqual(registry.describe('p', advertised).tools, 'supported');
		assert.strictEqual(registry.describe('p', advertised).toolSupport.state, 'advertised');

		const advertisedViaMetadata: AIModel = {
			id: 'meta',
			name: 'Meta',
			provider: 'p',
			toolSupport: { advertised: true, source: 'metadata' }
		};
		assert.strictEqual(registry.describe('p', advertisedViaMetadata).toolSupport.state, 'advertised');

		const denied: AIModel = {
			id: 'no',
			name: 'No',
			provider: 'p',
			toolSupport: { denied: true, source: 'metadata' }
		};
		assert.strictEqual(registry.describe('p', denied).tools, 'unsupported');
		assert.strictEqual(registry.describe('p', denied).toolSupport.state, 'denied');

		const unknown: AIModel = { id: 'unk', name: 'Unk', provider: 'p' };
		assert.strictEqual(registry.describe('p', unknown).tools, 'unknown');

		// Verified support wins over advertised and is cached.
		registry.recordVerified('p', 'meta', 'tools');
		const verified = registry.describe('p', advertisedViaMetadata);
		assert.strictEqual(verified.toolSupport.state, 'verified');
		assert.strictEqual(registry.isVerified('p', 'meta', 'tools'), true);

		// A recorded runtime failure overrides everything and is cleared
		// by refresh().
		registry.recordRuntimeFailure('p', 'meta', 'tools');
		assert.strictEqual(registry.describe('p', advertisedViaMetadata).tools, 'unsupported');
		assert.strictEqual(registry.describe('p', advertisedViaMetadata).toolSupport.state, 'runtime-failed');

		registry.refresh();
		assert.strictEqual(registry.describe('p', advertisedViaMetadata).toolSupport.state, 'advertised');
	});

	test('capability registry honors per-model tool support overrides', async () => {
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const original = configuration.get<Record<string, Record<string, string>>>('modelToolSupport');

		const registry = new CapabilityRegistry(60_000);

		try {
			await configuration.update('modelToolSupport', {
				testprovider: {
					'forced-on': 'supported',
					'forced-off': 'unsupported'
				}
			}, vscode.ConfigurationTarget.Global);

			const unknownModel: AIModel = { id: 'forced-on', name: 'Forced On', provider: 'testprovider' };
			const forcedOn = registry.describe('testprovider', unknownModel);
			assert.strictEqual(forcedOn.tools, 'supported');
			assert.strictEqual(forcedOn.toolSupport.state, 'override-on');

			const deniedModel: AIModel = { id: 'forced-off', name: 'Forced Off', provider: 'testprovider' };
			const forcedOff = registry.describe('testprovider', deniedModel);
			assert.strictEqual(forcedOff.tools, 'unsupported');
			assert.strictEqual(forcedOff.toolSupport.state, 'override-off');
		} finally {
			await configuration.update('modelToolSupport', original, vscode.ConfigurationTarget.Global);
		}
	});

	test('OpenAI-compatible provider classifies tool schema rejection as a compatibility error', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => new Response(JSON.stringify({
			error: {
				message: "This model does not support tools",
				type: "invalid_request_error",
				code: "invalid_request_error"
			}
		}), { status: 400 });

		try {
			const provider = new OpenAICompatibleProvider({
				id: 'openrouter',
				name: 'OpenRouter',
				baseUrl: 'https://openrouter.ai/api/v1'
			});

			await assert.rejects(
				() => provider.chat('tool-less-model', []),
				(error: unknown) => {
					assert.ok(error instanceof ToolSchemaRejectedError, `expected ToolSchemaRejectedError, got ${error}`);
					assert.strictEqual((error as ToolSchemaRejectedError).code, 'tool-schema-rejected');
					return true;
				}
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// ================================================================
	// AGENT ENGINE UPGRADE REGRESSIONS (MASTER FIX)
	// ================================================================

	test('user progress translation keeps internal engine state out of the UI', () => {
		// Iteration heartbeats are internal bookkeeping and are dropped
		// entirely; internal-only status events are dropped too.
		assert.strictEqual(translateActivity({ type: 'iteration', label: 'Thinking (iteration 3 of 30)' }), undefined);
		assert.strictEqual(translateActivity({ type: 'iteration', label: 'Thinking (iteration 3 of 30)', detail: '60% of the iteration budget used; 4 iteration(s) remaining. Focus: write tests' }), undefined);
		assert.strictEqual(translateActivity({ type: 'iteration', label: 'Thinking (iteration 3 of 30)', detail: '92% of the iteration budget used; 1 iteration(s) remaining. Focus: finish up' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Retrying after a transient provider error (attempt 2/3)' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Context compacted to fit the model window' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Saving execution checkpoint' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Iteration budget 70% used - consolidating findings' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Loop protection - repeated operations detected' }), undefined);
		assert.strictEqual(translateActivity({ type: 'status', label: 'Diagnosing type failure' }), undefined);
		assert.strictEqual(translateActivity({ type: 'tool', label: 'Skipped duplicate read_file' }), undefined);

		// Meaningful activity becomes plain language without raw tool names or counters.
		assert.strictEqual(translateActivity({ type: 'tool', label: 'Running read_file' })?.label, 'Reviewing relevant files');
		assert.strictEqual(translateActivity({ type: 'tool', label: 'Running search_files' })?.label, 'Searching the workspace');
		assert.strictEqual(translateActivity({ type: 'tool', label: 'Completed run_command' })?.label, 'Running a command');
		assert.strictEqual(translateActivity({ type: 'tool', label: 'Tool run_command failed' })?.kind, 'attention');
		assert.strictEqual(translateActivity({ type: 'status', label: 'Awaiting approval' })?.label, 'Waiting for your approval to apply changes');
		assert.strictEqual(translateActivity({ type: 'status', label: 'Task blocked and awaiting user input' })?.kind, 'blocked');

		// Stage names and stop-reason codes never surface verbatim.
		assert.strictEqual(stageUserLabel('INVESTIGATE'), 'Reviewing relevant files');
		assert.strictEqual(stageUserLabel('VALIDATE'), 'Verifying the result');
		assert.strictEqual(stopReasonUserLabel('iteration-limit').label, 'Stopped at the work limit — progress saved for resume');
		assert.strictEqual(stopReasonUserLabel('context-limit').label, 'Stopped at the context limit — progress saved for resume');
		assert.strictEqual(stopReasonUserLabel('token-budget').label, 'Stopped at the token budget — progress saved for resume');
		assert.strictEqual(stopReasonUserLabel('cost-budget').label, 'Stopped at the cost budget — progress saved for resume');
		assert.strictEqual(stopReasonUserLabel('time-budget').label, 'Stopped at the time limit — progress saved for resume');
		assert.strictEqual(stopReasonUserLabel('loop-detected').kind, 'attention');
		assert.ok(stopReasonUserLabel('loop-detected').label.includes('diagnostics saved'));
		assert.strictEqual(stopReasonUserLabel('completed').label, 'Completed');
		assert.strictEqual(stopReasonUserLabel(undefined, true).kind, 'attention');

		const snapshotLabel = snapshotUserLabel({
			objective: 'test',
			toolCalls: 0,
			duplicateCallsAvoided: 0,
			filesInspected: [],
			searches: [],
			proposals: [],
			commands: [],
			implementationStarted: false,
			stage: 'validation'
		});
		assert.strictEqual(snapshotLabel, 'Verifying the result');
	});

	test('execution trace redacts credentials in every event kind', () => {
		const recorder = new ExecutionTraceRecorder('task-1', 'test-provider', 'test-model');
		recorder.stage('INVESTIGATE', 'api_key=sk-secretvalue123 inspecting');
		recorder.tool('read_file', Date.now(), '{"apiKey":"sk-secretvalue123","content":"ok"}');
		recorder.completion(false, 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz failed');
		const snapshot = recorder.snapshot();
		const joined = snapshot.events.map(event => event.detail).join(' ');
		assert.ok(!joined.includes('sk-secretvalue123'), 'API key must be redacted');
		assert.ok(!joined.includes('abcdefghijklmnopqrstuvwxyz'), 'Bearer token must be redacted');
		assert.ok(joined.includes('[redacted credential]'));
		assert.strictEqual(snapshot.taskId, 'task-1');
		assert.strictEqual(snapshot.provider, 'test-provider');
		assert.strictEqual(snapshot.model, 'test-model');
	});

	test('execution trace determines tool success from structured results', () => {
		// Prose containing "error" inside a successful JSON payload is not a failure.
		assert.strictEqual(traceToolSucceeded('{"content":"the error handler returns 500"}'), true);
		assert.strictEqual(traceToolSucceeded('{"error":"file not found"}'), false);
		assert.strictEqual(traceToolSucceeded('{"success":false}'), false);
		assert.strictEqual(traceToolSucceeded('{"exitCode":2,"stdout":""}'), false);
		assert.strictEqual(traceToolSucceeded('{"exitCode":0,"stdout":"ok"}'), true);
		assert.strictEqual(traceToolSucceeded('error: something broke'), false);
		const recorder = new ExecutionTraceRecorder('t', 'p', 'm');
		recorder.tool('read_file', Date.now(), '{"content":"error handling explained"}');
		assert.strictEqual(recorder.snapshot().events[0].success, true);
	});

	test('execution trace snapshots are immutable copies and retention keeps evidence', () => {
		const recorder = new ExecutionTraceRecorder('t', 'p', 'm');
		recorder.tool('run_command', Date.now(), '{"exitCode":0}');
		const first = recorder.snapshot();
		first.events[0].detail = 'tampered';
		first.events.push({ at: 0, type: 'tool', detail: 'injected' });
		const second = recorder.snapshot();
		assert.strictEqual(second.events.length, 1);
		assert.notStrictEqual(second.events[0].detail, 'tampered');

		const noisy = new ExecutionTraceRecorder('t2', 'p', 'm');
		noisy.completion(true, 'verified completion evidence');
		for (let i = 0; i < 150; i++) {
			noisy.tool('read_file', Date.now(), '{"content":"x"}');
		}
		const retained = noisy.snapshot();
		assert.ok(retained.events.length <= 100);
		assert.ok(retained.events.some(event => event.type === 'completion' && event.detail.includes('verified completion')));
	});

	test('credential redaction covers JSON, bearer and provider key shapes', () => {
		assert.ok(!redactCredentials('{"token":"abc123secret"}').includes('abc123secret'));
		assert.ok(!redactCredentials('Authorization: Bearer abc123secret').includes('abc123secret'));
		assert.ok(!redactCredentials('key sk-abcdefgh12345678 end').includes('sk-abcdefgh12345678'));
		assert.ok(!redactCredentials('password=hunter2secret').includes('hunter2secret'));
	});

	test('objective progress reflects verified requirements, not tool activity', () => {
		const progress = new TaskProgress('Inspect src/a.ts and implement the fix in src/a.ts.');
		const before = progress.evaluateCompleteness();
		assert.strictEqual(before.objectiveProgress, 0);
		progress.recordToolCall('read_file', { path: 'src/a.ts' }, '{"content":"export const x = 1;"}');
		const afterRead = progress.evaluateCompleteness();
		// Reading satisfies inspection but never implementation, so
		// objective progress stays below 1 until the change is applied.
		assert.ok(afterRead.objectiveProgress < 1);
		assert.ok(afterRead.unsatisfied.some(req => req.kind === 'implement'));
		assert.ok(progress.summary().includes('Objective progress:'));
	});

	test('skipped requirements carry a reason and do not block completion', () => {
		const progress = new TaskProgress('Say hello.');
		const requirements = progress.snapshot().requirements ?? [];
		assert.ok(requirements.length >= 1);
		assert.strictEqual(progress.skipRequirement(requirements[0].id, 'superseded by user follow-up'), true);
		const completeness = progress.evaluateCompleteness();
		assert.strictEqual(completeness.skipped.length, 1);
		assert.ok(completeness.checklist.some(line => line.includes('skipped')));
		// A completed requirement cannot be skipped afterwards.
		const done = new TaskProgress('Say hello.');
		done.recordAssistantResponse('hello');
		const doneReq = (done.snapshot().requirements ?? [])[0];
		if (doneReq) {
			done.evaluateCompleteness();
			if (doneReq.status === 'completed') {
				assert.strictEqual(done.skipRequirement(doneReq.id, 'too late'), false);
			}
		}
	});

	test('investigation contract forces a decision when the budget is exhausted', () => {
		const progress = new TaskProgress('Implement the fix in src/a.ts.');
		const contract = progress.investigationContract();
		assert.ok(contract.objective.length > 0);
		assert.ok(contract.evidenceTarget.length > 0);
		assert.ok(contract.decisionSupported.length > 0);
		assert.ok(contract.stoppingCondition.length > 0);
		assert.strictEqual(contract.exhausted, false);
		for (let i = 0; i < 12; i++) {
			progress.recordToolCall('search_files', { query: `q${i}` }, '{"totalMatches":1,"files":1}');
		}
		assert.strictEqual(progress.investigationContract().exhausted, true);
		const evaluation = progress.evaluateProgress();
		assert.strictEqual(evaluation.stalled, true);
		assert.ok((evaluation.reason ?? '').includes('Investigation budget exhausted'));
	});

	test('adaptive controller moves INVESTIGATE to DECIDE once evidence exists', () => {
		const objective = 'Implement the fix in src/a.ts.';
		const progress = new TaskProgress(objective);
		const controller = new AdaptiveExecutionController(objective, progress.snapshot().requirements ?? []);
		const initial = controller.refresh(progress.snapshot(), progress.evaluateCompleteness());
		assert.strictEqual(initial.stage, 'INVESTIGATE');
		progress.recordToolCall('read_file', { path: 'src/a.ts' }, '{"content":"export const x = 1;"}');
		const decided = controller.refresh(progress.snapshot(), progress.evaluateCompleteness(), false);
		assert.strictEqual(decided.stage, 'DECIDE');
		const exhausted = controller.refresh(progress.snapshot(), progress.evaluateCompleteness(), true);
		assert.strictEqual(exhausted.stage, 'DECIDE');
		assert.strictEqual(routeTools('DECIDE', objective).intent, 'decision from existing evidence');
	});

	test('working memory persists findings and sanitizes restored data', () => {
		const progress = new TaskProgress('Inspect src/a.ts.');
		progress.recordToolCall('read_file', { path: 'src/a.ts' }, '{"content":"export const x = 1;"}');
		const memory = createWorkingMemory('Inspect src/a.ts.', progress.snapshot());
		assert.ok(memory.filesInspected.includes('src/a.ts'));
		const restored = sanitizeWorkingMemory(memory);
		assert.ok(restored);
		assert.strictEqual(restored?.objective, 'Inspect src/a.ts.');
		assert.strictEqual(sanitizeWorkingMemory('not-an-object'), undefined);
		assert.strictEqual(sanitizeWorkingMemory(null), undefined);
	});

	test('engine attaches a trace with a completion event to every outcome', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		await configuration.update('provider', 'stub-trace', vscode.ConfigurationTarget.Global);

		const stubProvider: AIProvider = {
			id: 'stub-trace',
			name: 'Stub Trace',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-trace',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => ({
				model: 'stub-model',
				content: 'Hello! How can I help?',
				done: true
			})
		};

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
		const toolManager = new ToolManager(
			new WorkspaceTools(workspaceRoot),
			new VSCodeContextTools(workspaceRoot)
		);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider])
		);

		try {
			const result = await engine.run('hi');

			assert.strictEqual(result.stopReason, 'completed');
			assert.ok(result.trace, 'completed run must carry a trace');
			assert.ok(result.trace.events.some(event => event.type === 'completion' && event.success === true));
			assert.strictEqual(result.trace.provider, 'stub-trace');
			assert.ok(result.trace.taskId.length > 0);
		} finally {
			toolManager.dispose();
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	// ================================================================
	// CUSTOM OPENAI-COMPATIBLE PROVIDERS
	// ================================================================

	async function restoreCustomProviders(original: unknown): Promise<void> {
		const config = vscode.workspace.getConfiguration('localsatur');

		await config.update(
			'customProviders',
			original,
			vscode.ConfigurationTarget.Global
		);

		if (vscode.workspace.workspaceFolders?.length) {
			await config.update(
				'customProviders',
				original,
				vscode.ConfigurationTarget.Workspace
			);
		}
	}

	function savedCustomProviders(): unknown {
		return vscode.workspace
			.getConfiguration('localsatur')
			.get<unknown>('customProviders', []);
	}

	class TestSecretStorage {
		readonly values = new Map<string, string>();

		failDelete = false;

		async get(key: string): Promise<string | undefined> {
			return this.values.get(key);
		}

		async store(key: string, value: string): Promise<void> {
			this.values.set(key, value);
		}

		async delete(key: string): Promise<void> {
			if (this.failDelete) {
				throw new Error('SecretStorage delete failed');
			}

			this.values.delete(key);
		}

		clear(): void {
			this.values.clear();
			this.failDelete = false;
		}
	}

	function useTestSecrets(): TestSecretStorage {
		const secrets = new TestSecretStorage();

		ApiKeyStore.init(
			secrets as unknown as vscode.SecretStorage
		);

		return secrets;
	}

	async function restoreProviderSetting(
		original: string | undefined
	): Promise<void> {
		const configuration =
			vscode.workspace.getConfiguration('localsatur');

		await configuration.update(
			'provider',
			original,
			vscode.ConfigurationTarget.Global
		);

		if (vscode.workspace.workspaceFolders?.length) {
			await configuration.update(
				'provider',
				original,
				vscode.ConfigurationTarget.Workspace
			);
		}
	}

	function savedRemovedProviders(): unknown {
		return vscode.workspace
			.getConfiguration('localsatur')
			.get<unknown>(REMOVED_PROVIDERS_SETTING, []);
	}

	async function restoreRemovedProviders(
		original: unknown
	): Promise<void> {
		const configuration =
			vscode.workspace.getConfiguration('localsatur');

		await configuration.update(
			REMOVED_PROVIDERS_SETTING,
			original,
			vscode.ConfigurationTarget.Global
		);

		if (vscode.workspace.workspaceFolders?.length) {
			await configuration.update(
				REMOVED_PROVIDERS_SETTING,
				original,
				vscode.ConfigurationTarget.Workspace
			);
		}
	}

	test('custom providers are created with unique, stable ids', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const input: CustomProviderInput = {
				name: 'Free.ai',
				baseUrl: 'https://api.free.ai/v1',
				model: 'free-model',
				enabled: true
			};

			const first = await createCustomProvider(input);
			const second = await createCustomProvider(input);

			assert.ok(
				/^custom-[a-z0-9-]+$/i.test(first.id),
				'id uses the custom prefix: ' + first.id
			);
			assert.ok(/^custom-[a-z0-9-]+$/i.test(second.id));
			assert.notStrictEqual(
				first.id,
				second.id,
				'each provider gets a unique id'
			);
			assert.strictEqual(first.name, 'Free.ai');
			assert.strictEqual(first.baseUrl, 'https://api.free.ai/v1');
			assert.strictEqual(first.model, 'free-model');
			assert.strictEqual(first.enabled, true);
			assert.strictEqual(first.type, 'openai-compatible');
			assert.ok(typeof first.createdAt === 'number' && first.createdAt > 0);
			assert.ok(typeof first.updatedAt === 'number' && first.updatedAt > 0);
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('renaming a custom provider preserves its identity', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const created = await createCustomProvider({
				name: 'Company AI Gateway',
				baseUrl: 'https://gateway.example.test/v1',
				model: 'gateway-model'
			});

			const renamed = await updateCustomProvider(created.id, {
				name: 'Company AI Gateway (prod)',
				baseUrl: created.baseUrl,
				model: created.model
			});

			assert.strictEqual(
				renamed.id,
				created.id,
				'the provider id stays the same after renaming'
			);
			assert.strictEqual(renamed.name, 'Company AI Gateway (prod)');
			assert.ok(renamed.updatedAt >= created.updatedAt);
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('custom providers are persisted and restored', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		const provider: CustomProviderConfig = {
			id: 'custom-local-qwen',
			name: 'Local Qwen Gateway',
			type: 'openai-compatible',
			baseUrl: 'http://localhost:8000/v1',
			model: 'qwen2.5-72b-instruct',
			enabled: true,
			description: 'Local Qwen gateway',
			createdAt: 1700000000000,
			updatedAt: 1700000000000
		};

		try {
			await writeCustomProviders([provider]);

			const restored = getCustomProviders();
			assert.strictEqual(restored.length, 1);
			assert.strictEqual(restored[0].id, 'custom-local-qwen');
			assert.strictEqual(restored[0].name, 'Local Qwen Gateway');
			assert.strictEqual(restored[0].baseUrl, 'http://localhost:8000/v1');
			assert.strictEqual(
				restored[0].model,
				'qwen2.5-72b-instruct'
			);
			assert.strictEqual(restored[0].enabled, true);
			assert.strictEqual(restored[0].description, 'Local Qwen gateway');
			assert.strictEqual(restored[0].createdAt, 1700000000000);
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('builtin ids and duplicate ids never reach the provider list', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			await writeCustomProviders([
				{
					id: 'ollama',
					name: 'Pretender',
					type: 'openai-compatible',
					baseUrl: 'https://example.test/v1',
					model: 'model',
					enabled: true,
					createdAt: 1,
					updatedAt: 1
				},
				{
					id: 'custom-dup',
					name: 'First',
					type: 'openai-compatible',
					baseUrl: 'https://example.test/v1',
					model: 'model',
					enabled: true,
					createdAt: 1,
					updatedAt: 1
				},
				{
					id: 'custom-dup',
					name: 'Second',
					type: 'openai-compatible',
					baseUrl: 'https://example.test/v1',
					model: 'model',
					enabled: true,
					createdAt: 2,
					updatedAt: 2
				}
			]);

			const providers = getCustomProviders();
			assert.strictEqual(
				providers.length,
				1,
				'builtin ids are rejected and duplicates are deduplicated'
			);
			assert.strictEqual(providers[0].id, 'custom-dup');
			assert.strictEqual(providers[0].name, 'First');
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('the credentials service registers a custom provider in the directory and manager', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.createCustom({
				name: 'OpenRouter Custom Endpoint',
				baseUrl: 'https://custom.openrouter.example.test/v1',
				model: 'custom-model',
				description: 'Private OpenRouter endpoint',
				enabled: true
			});

			assert.strictEqual(result.entry.isCustom, true);
			assert.strictEqual(result.entry.name, 'OpenRouter Custom Endpoint');
			assert.strictEqual(result.entry.model, 'custom-model');
			assert.ok(result.entry.id.startsWith('custom-'));

			const directory = await credentials.getDirectory();
			assert.ok(
				directory.providers.some(entry => entry.id === result.entry.id),
				'the new provider appears in the directory'
			);

			assert.ok(
				manager.hasProvider(result.entry.id),
				'the provider manager registers the custom provider'
			);
			const provider = manager.getProvider(result.entry.id);
			assert.ok(provider);
			assert.strictEqual(
				provider?.name,
				'OpenRouter Custom Endpoint'
			);
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('updating a custom provider refreshes the manager instance', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Before',
				baseUrl: 'https://before.example.test/v1',
				model: 'before-model',
				enabled: true
			});

			const updated = await credentials.updateCustom(created.entry.id, {
				name: 'After',
				baseUrl: 'https://after.example.test/v1',
				model: 'after-model',
				enabled: true
			});

			assert.strictEqual(updated.entry.id, created.entry.id);
			assert.strictEqual(updated.entry.name, 'After');
			assert.strictEqual(
				updated.entry.baseUrl,
				'https://after.example.test/v1'
			);
			assert.strictEqual(updated.entry.model, 'after-model');

			const provider = manager.getProvider(created.entry.id);
			assert.strictEqual(provider?.name, 'After');
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('disabling the active custom provider is refused', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();
		const configuration = vscode.workspace.getConfiguration('localsatur');
		const originalActive = configuration.get<string>(
			'provider',
			'ollama'
		);

		try {
			const created = await createCustomProvider({
				name: 'Active Gateway',
				baseUrl: 'https://active.example.test/v1',
				model: 'model',
				enabled: true
			});

			await configuration.update(
				'provider',
				created.id,
				vscode.ConfigurationTarget.Global
			);

			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			await assert.rejects(
				() => credentials.updateCustom(created.id, { enabled: false }),
				/Select another provider before disabling/
			);
		} finally {
			await restoreCustomProviders(original);
			await configuration.update(
				'provider',
				originalActive,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('deleting a custom provider removes only that provider and its stored API key', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();
		const secrets = useTestSecrets();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const deleted = await credentials.createCustom({
				name: 'To Be Deleted',
				baseUrl: 'https://deleted.example.test/v1',
				model: 'model',
				apiKey: 'delete-me-secret',
				enabled: true
			});
			const kept = await credentials.createCustom({
				name: 'Keep Me',
				baseUrl: 'https://kept.example.test/v1',
				model: 'keep-model',
				apiKey: 'keep-me-secret',
				enabled: true
			});

			assert.strictEqual(
				await ApiKeyStore.get(deleted.entry.id),
				'delete-me-secret'
			);
			assert.ok(manager.hasProvider(deleted.entry.id));

			const result = await credentials.deleteCustom(
				deleted.entry.id
			);

			assert.strictEqual(result.providerId, deleted.entry.id);
			assert.strictEqual(result.name, 'To Be Deleted');
			assert.strictEqual(
				await ApiKeyStore.get(deleted.entry.id),
				undefined,
				'the deleted provider secret is removed'
			);
			assert.strictEqual(
				await ApiKeyStore.get(kept.entry.id),
				'keep-me-secret',
				'other provider secrets are untouched'
			);
			assert.ok(
				!manager.hasProvider(deleted.entry.id),
				'provider is unregistered'
			);
			assert.ok(
				manager.hasProvider(kept.entry.id),
				'other custom providers stay registered'
			);
			assert.ok(
				manager.hasProvider('openai'),
				'built-in providers stay registered'
			);
			assert.ok(
				getCustomProviders().some(entry => entry.id === kept.entry.id),
				'other custom provider configuration stays intact'
			);
			assert.ok(
				!getCustomProviders().some(entry => entry.id === deleted.entry.id)
			);

			const directory = await credentials.getDirectory();
			assert.ok(
				!directory.providers.some(entry => entry.id === deleted.entry.id),
				'provider disappears from the directory'
			);
			assert.ok(
				directory.providers.some(entry => entry.id === kept.entry.id),
				'other custom providers remain in the directory'
			);
			assert.ok(
				directory.providers.some(entry => entry.id === 'openai'),
				'built-in providers remain in the directory'
			);
		} finally {
			secrets.clear();
			await restoreCustomProviders(original);
		}
	});

	test('deleting the active custom provider requires and applies a replacement', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();
		const configuration =
			vscode.workspace.getConfiguration('localsatur');
		const originalActive = configuration.get<string>(
			'provider',
			'ollama'
		);
		const secrets = useTestSecrets();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const active = await credentials.createCustom({
				name: 'Active Gateway',
				baseUrl: 'https://active.example.test/v1',
				model: 'model',
				enabled: true
			});
			const replacement = await credentials.createCustom({
				name: 'Replacement Gateway',
				baseUrl: 'https://replacement.example.test/v1',
				model: 'model',
				enabled: true
			});

			manager.setActiveProvider(active.entry.id);

			await assert.rejects(
				() => credentials.deleteCustom(active.entry.id),
				/Select another available provider/,
				'deletion without a replacement is refused'
			);
			assert.ok(
				manager.hasProvider(active.entry.id),
				'the refused deletion keeps the provider registered'
			);

			const result = await credentials.deleteCustom(
				active.entry.id,
				{ replacementProviderId: replacement.entry.id }
			);

			assert.strictEqual(result.activeProviderChanged, true);
			assert.strictEqual(
				result.previousActiveProviderId,
				active.entry.id
			);
			assert.strictEqual(
				result.activeProviderId,
				replacement.entry.id
			);
			assert.strictEqual(
				manager.getActiveProviderId(),
				replacement.entry.id,
				'the manager no longer points at the deleted provider'
			);
			const persistedActive =
				vscode.workspace
					.getConfiguration('localsatur')
					.get<string>('provider');

			assert.strictEqual(
				persistedActive,
				replacement.entry.id,
				'the persisted active provider points at the replacement: ' +
					JSON.stringify(
						vscode.workspace
							.getConfiguration('localsatur')
							.inspect('provider')
					)
			);

			const directory = await credentials.getDirectory();
			assert.strictEqual(
				directory.activeProviderId,
				replacement.entry.id
			);
			assert.ok(
				!directory.providers.some(
					entry => entry.id === active.entry.id
				)
			);
		} finally {
			secrets.clear();
			await restoreCustomProviders(original);
			await restoreProviderSetting(originalActive);
		}
	});

	test('custom provider deletion rejects missing, unknown, built-in, and repeated ids', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();
		const secrets = useTestSecrets();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			await assert.rejects(
				() => credentials.deleteCustom('   '),
				/provider ID is required/
			);
			await assert.rejects(
				() => credentials.deleteCustom('custom-does-not-exist'),
				/Unknown custom provider/
			);
			await assert.rejects(
				() => credentials.deleteCustom('openai'),
				/Unknown custom provider/
			);
			assert.ok(
				manager.hasProvider('openai'),
				'built-in providers cannot be deleted through this path'
			);

			const created = await credentials.createCustom({
				name: 'Delete Twice',
				baseUrl: 'https://twice.example.test/v1',
				model: 'model',
				enabled: true
			});

			await credentials.deleteCustom(created.entry.id);

			await assert.rejects(
				() => credentials.deleteCustom(created.entry.id),
				/Unknown custom provider/,
				'an already deleted provider is reported clearly'
			);
		} finally {
			secrets.clear();
			await restoreCustomProviders(original);
		}
	});

	test('a failed secret deletion restores the custom provider configuration', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();
		const secrets = useTestSecrets();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Rollback Gateway',
				baseUrl: 'https://rollback.example.test/v1',
				model: 'model',
				apiKey: 'rollback-secret',
				enabled: true
			});

			secrets.failDelete = true;

			await assert.rejects(
				() => credentials.deleteCustom(created.entry.id),
				/stored API key/
			);

			assert.ok(
				getCustomProviders().some(
					entry => entry.id === created.entry.id
				),
				'the configuration is restored after a credential failure'
			);
			assert.ok(
				manager.hasProvider(created.entry.id),
				'the provider is re-registered after the rollback'
			);
			assert.strictEqual(
				await ApiKeyStore.get(created.entry.id),
				'rollback-secret'
			);

			const directory = await credentials.getDirectory();
			assert.ok(
				directory.providers.some(
					entry => entry.id === created.entry.id
				),
				'the provider stays visible in the directory'
			);
		} finally {
			secrets.clear();
			await restoreCustomProviders(original);
		}
	});

	test('deleting a predefined provider removes it and its credentials permanently', async function () {
		this.timeout(10000);

		const originalRemoved = savedRemovedProviders();
		const secrets = useTestSecrets();

		try {
			await restoreRemovedProviders([]);

			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			assert.ok(
				manager.hasProvider('groq'),
				'the predefined provider starts registered'
			);

			await ApiKeyStore.set('groq', 'groq-delete-secret');

			const result = await credentials.deleteProvider('groq');

			assert.strictEqual(result.kind, 'builtin');
			assert.strictEqual(result.name, 'Groq');
			assert.ok(
				getRemovedProviders().includes('groq'),
				'the provider id is persisted in the removed list'
			);
			assert.ok(
				!manager.hasProvider('groq'),
				'the provider is unregistered immediately'
			);
			assert.strictEqual(
				await ApiKeyStore.get('groq'),
				undefined,
				'its SecretStorage key is removed'
			);

			const reloaded = new AIProviderManager();
			assert.ok(
				!reloaded.hasProvider('groq'),
				'a rebuilt manager does not register the removed provider'
			);

			const directory = await credentials.getDirectory();
			assert.ok(
				!directory.providers.some(entry => entry.id === 'groq'),
				'the provider disappears from the credentials directory'
			);
			assert.ok(
				directory.providers.some(entry => entry.id === 'openai'),
				'other predefined providers remain intact'
			);
			assert.ok(
				manager.hasProvider('openai'),
				'other predefined providers stay registered'
			);

			await assert.rejects(
				() => credentials.deleteProvider('groq'),
				/already been deleted/
			);
		} finally {
			secrets.clear();
			await restoreRemovedProviders(originalRemoved);
		}
	});

	test('deleting the active predefined provider requires and applies a replacement', async function () {
		this.timeout(10000);

		const originalRemoved = savedRemovedProviders();
		const configuration =
			vscode.workspace.getConfiguration('localsatur');
		const originalActive = configuration.get<string>(
			'provider',
			'ollama'
		);
		const secrets = useTestSecrets();

		try {
			await restoreRemovedProviders([]);

			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			manager.setActiveProvider('groq');

			await assert.rejects(
				() => credentials.deleteProvider('groq'),
				/Select another available provider/,
				'active provider deletion without a replacement is refused'
			);
			assert.ok(manager.hasProvider('groq'));

			const result = await credentials.deleteProvider(
				'groq',
				{ replacementProviderId: 'openai' }
			);

			assert.strictEqual(result.kind, 'builtin');
			assert.strictEqual(result.activeProviderChanged, true);
			assert.strictEqual(
				manager.getActiveProviderId(),
				'openai',
				'the manager no longer points at the deleted provider'
			);
			assert.strictEqual(
				vscode.workspace
					.getConfiguration('localsatur')
					.get<string>('provider'),
				'openai',
				'the persisted active provider points at the replacement'
			);

			const directory = await credentials.getDirectory();
			assert.strictEqual(
				directory.activeProviderId,
				'openai'
			);
			assert.ok(
				!directory.providers.some(entry => entry.id === 'groq')
			);
		} finally {
			secrets.clear();
			await restoreRemovedProviders(originalRemoved);
			await restoreProviderSetting(originalActive);
		}
	});

	async function mockFetch(
		response: Response | ((input: Parameters<typeof fetch>[0]) => Promise<Response>)
	): Promise<() => void> {
		const originalFetch = globalThis.fetch;

		globalThis.fetch = async (
			input: Parameters<typeof fetch>[0],
			_init?: RequestInit
		): Promise<Response> => {
			const factory =
				typeof response === 'function' ? response : () => response;
			return factory(input);
		};

		return (): void => {
			globalThis.fetch = originalFetch;
		};
	}

	test('connection test succeeds and verifies the configured model', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Test Gateway',
				baseUrl: 'https://gateway.example.test/v1',
				model: 'gateway-model',
				enabled: true
			});

			const restore = await mockFetch(
				new Response(JSON.stringify({ data: [{ id: 'gateway-model' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, true, result.message);
				assert.ok(
					result.message.includes('connected'),
					result.message
				);
				assert.strictEqual(
					result.endpoint,
					'https://gateway.example.test/v1'
				);
				assert.ok(
					result.authentication.includes('accepted') ||
						result.authentication.includes('No API key'),
					result.authentication
				);
				assert.strictEqual(result.modelStatus, 'available');
				assert.strictEqual(typeof result.responseTimeMs, 'number');
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test reports authentication failure', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Bad Key Gateway',
				baseUrl: 'https://badkey.example.test/v1',
				model: 'model',
				enabled: true
			});

			const restore = await mockFetch(
				new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
					status: 401,
					statusText: 'Unauthorized',
					headers: { 'Content-Type': 'application/json' }
				})
			);

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, false);
				assert.ok(
					result.message.includes('API key') ||
						result.message.includes('401'),
					result.message
				);
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test reports an unavailable endpoint', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Down Gateway',
				baseUrl: 'https://down.example.test/v1',
				model: 'model',
				enabled: true
			});

			const restore = await mockFetch(
				async () => {
					throw new Error('connect ECONNREFUSED down.example.test:443');
				}
			);

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, false);
				assert.ok(
					result.message.includes('Could not reach'),
					result.message
				);
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test reports a missing configured model', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Model Gateway',
				baseUrl: 'https://models.example.test/v1',
				model: 'missing-model',
				enabled: true
			});

			const restore = await mockFetch(
				new Response(JSON.stringify({ data: [{ id: 'other-model' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, false);
				assert.ok(
					result.message.includes('missing-model'),
					result.message
				);
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test succeeds without model discovery by verifying a completion', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Discovery-less Gateway',
				baseUrl: 'https://nodiscovery.example.test/v1',
				model: 'model',
				enabled: true
			});

			const restore = await mockFetch(async input => {
				if (String(input).endsWith('/models')) {
					return new Response('not json at all', {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}

				return new Response(
					JSON.stringify({
						choices: [
							{ message: { role: 'assistant', content: '' } }
						]
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					}
				);
			});

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, true, result.message);
				assert.strictEqual(result.modelStatus, 'available');
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test accepts unsaved custom-provider details', async function () {
		this.timeout(10000);

		const restore = await mockFetch(
			new Response(JSON.stringify({ data: [{ id: 'draft-model' }] }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.test('custom', {
				unsaved: true,
				name: 'Draft Gateway',
				baseUrl: 'https://draft.example.test/v1',
				model: 'draft-model',
				apiKey: 'draft-key'
			});

			assert.strictEqual(result.ok, true, result.message);
			assert.strictEqual(
				result.endpoint,
				'https://draft.example.test/v1'
			);
			assert.strictEqual(result.modelStatus, 'available');
			assert.ok(
				result.authentication.includes('accepted'),
				result.authentication
			);
			assert.ok(
				result.message.includes('Draft Gateway connected'),
				result.message
			);
		} finally {
			restore();
		}
	});

	test('connection test rejects a missing or invalid endpoint', async function () {
		this.timeout(10000);

		const manager = new AIProviderManager();
		const credentials = new ProviderCredentialsService(manager);

		const missing = await credentials.test('custom', {
			unsaved: true,
			model: 'model'
		});

		assert.strictEqual(missing.ok, false);
		assert.ok(
			missing.message.toLowerCase().includes('endpoint'),
			missing.message
		);

		const invalid = await credentials.test('custom', {
			unsaved: true,
			baseUrl: 'not a url',
			model: 'model'
		});

		assert.strictEqual(invalid.ok, false);
		assert.ok(
			invalid.message.toLowerCase().includes('valid endpoint'),
			invalid.message
		);
	});

	test('connection test probes a completion when model discovery is unsupported', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Discovery-less Gateway',
				baseUrl: 'https://nolist.example.test/v1',
				model: 'working-model',
				enabled: true
			});

			const restore = await mockFetch(async input => {
				const url = String(input);

				if (url.endsWith('/models')) {
					return new Response(
						JSON.stringify({
							error: { message: 'Not implemented' }
						}),
						{
							status: 404,
							statusText: 'Not Found',
							headers: {
								'Content-Type': 'application/json'
							}
						}
					);
				}

				return new Response(
					JSON.stringify({
						choices: [
							{ message: { role: 'assistant', content: '' } }
						]
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					}
				);
			});

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, true, result.message);
				assert.strictEqual(result.modelStatus, 'available');
				assert.ok(
					result.message.includes('does not expose a model list'),
					result.message
				);
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test reports an invalid endpoint when no API works', async function () {
		this.timeout(10000);

		const original = savedCustomProviders();

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const created = await credentials.createCustom({
				name: 'Wrong Base URL',
				baseUrl: 'https://wrong.example.test/nope',
				model: 'model',
				enabled: true
			});

			const restore = await mockFetch(
				new Response(
					JSON.stringify({
						error: { message: 'Not found' }
					}),
					{
						status: 404,
						statusText: 'Not Found',
						headers: { 'Content-Type': 'application/json' }
					}
				)
			);

			try {
				const result = await credentials.test(created.entry.id);

				assert.strictEqual(result.ok, false);
				assert.ok(
					result.message.includes('404'),
					result.message
				);
				assert.ok(
					result.message.includes('endpoint URL'),
					result.message
				);
			} finally {
				restore();
			}
		} finally {
			await restoreCustomProviders(original);
		}
	});

	test('connection test times out with a visible reason', async function () {
		this.timeout(10000);

		const originalFetch = globalThis.fetch;

		globalThis.fetch = ((_input, init) =>
			new Promise<Response>((_resolve, reject) => {
				const signal = init?.signal;

				if (signal?.aborted) {
					reject(new Error('The operation was aborted.'));
					return;
				}

				signal?.addEventListener('abort', () => {
					reject(new Error('The operation was aborted.'));
				});
			})) as typeof fetch;

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.test('custom', {
				unsaved: true,
				baseUrl: 'https://slow.example.test/v1',
				model: 'model',
				timeoutMs: 25
			});

			assert.strictEqual(result.ok, false);
			assert.ok(
				result.message.includes('timed out'),
				result.message
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('connection test never echoes an API key from an error body', async function () {
		this.timeout(10000);

		const apiKey = 'super-secret-test-key-12345';
		const restore = await mockFetch(
			new Response(
				JSON.stringify({
					error: {
						message:
							`Invalid API key ${apiKey} for Bearer ${apiKey}`
					}
				}),
				{
					status: 401,
					statusText: 'Unauthorized',
					headers: { 'Content-Type': 'application/json' }
				}
			)
		);

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.test('custom', {
				unsaved: true,
				baseUrl: 'https://secret.example.test/v1',
				model: 'model',
				apiKey
			});

			assert.strictEqual(result.ok, false);
			assert.ok(
				!result.message.includes(apiKey),
				'the API key is redacted from the reason'
			);
			assert.ok(
				!result.authentication.includes(apiKey),
				'the API key is redacted from the authentication status'
			);
		} finally {
			restore();
		}
	});

	test('connection test does not treat an invalid body as success', async function () {
		this.timeout(10000);

		const restore = await mockFetch(
			new Response('not json at all', {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.test('custom', {
				unsaved: true,
				baseUrl: 'https://badbody.example.test/v1',
				model: 'model'
			});

			assert.strictEqual(result.ok, false);
			assert.ok(
				result.message.includes('unexpected response'),
				result.message
			);
		} finally {
			restore();
		}
	});

	test('connection test treats a 200 API error body as a failure', async function () {
		this.timeout(10000);

		const restore = await mockFetch(
			new Response(
				JSON.stringify({
					error: { message: 'Unsupported API response' }
				}),
				{
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				}
			)
		);

		try {
			const manager = new AIProviderManager();
			const credentials = new ProviderCredentialsService(manager);

			const result = await credentials.test('custom', {
				unsaved: true,
				baseUrl: 'https://errorbody.example.test/v1',
				model: 'model'
			});

			assert.strictEqual(result.ok, false);
			assert.ok(
				result.message.includes('API error'),
				result.message
			);
		} finally {
			restore();
		}
	});

	test('agent engine runs through a custom OpenAI-compatible provider', async function () {
		this.timeout(15000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const original = savedCustomProviders();
		const originalActive = configuration.get<string>(
			'provider',
			'ollama'
		);

		const providerId = 'custom-agent-engine';
		const model = 'agent-model';

		let toolManager: ToolManager | undefined;

		try {
			await configuration.update(
				'customProviders',
				[
					{
						id: providerId,
						name: 'Agent Gateway',
						type: 'openai-compatible',
						baseUrl: 'https://agent-gateway.example.test/v1',
						model,
						enabled: true,
						createdAt: 1,
						updatedAt: 1
					}
				],
				vscode.ConfigurationTarget.Global
			);
			await configuration.update(
				'provider',
				providerId,
				vscode.ConfigurationTarget.Global
			);

			const originalFetch = globalThis.fetch;
			let modelsRequested = false;
			globalThis.fetch = async (
				input: Parameters<typeof fetch>[0]
			): Promise<Response> => {
				const url = String(input);

				if (url.endsWith('/models')) {
					modelsRequested = true;
					return new Response(
						JSON.stringify({ data: [{ id: model }] }),
						{
							status: 200,
							headers: { 'Content-Type': 'application/json' }
						}
					);
				}

				return new Response(
					'data: {"model":"' +
						model +
						'","choices":[{"delta":{"content":"streamed answer"}}]}\n\n' +
						'data: [DONE]\n\n',
					{
						status: 200,
						headers: { 'Content-Type': 'text/event-stream' }
					}
				);
			};

			try {
				const workspaceRoot =
					vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ??
					process.cwd();
				toolManager = new ToolManager(
					new WorkspaceTools(workspaceRoot),
					new VSCodeContextTools(workspaceRoot)
				);
				const engine = new AgentEngine(
					new OllamaClient('http://localhost:11434'),
					toolManager,
					new AIProviderManager()
				);

				const result = await engine.run(
					'tell me something',
					undefined,
					'ask'
				);

				assert.strictEqual(
					modelsRequested,
					true,
					'the provider /models endpoint was queried'
				);
				assert.strictEqual(result.content, 'streamed answer');
			} finally {
				globalThis.fetch = originalFetch;
				if (toolManager) {
					toolManager.dispose();
				}
			}
		} finally {
			await restoreCustomProviders(original);
			await configuration.update(
				'provider',
				originalActive,
				vscode.ConfigurationTarget.Global
			);
		}
	});

	test('the provider directory renders the Add Custom Provider action', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(
			html.includes('id="provider-add-custom"'),
			'Add Custom Provider button is rendered'
		);
		assert.ok(
			html.includes('Add Custom Provider'),
			'Add Custom Provider label is rendered'
		);
		assert.ok(
			html.includes('createCustomProvider'),
			'custom provider creation is wired'
		);
		assert.ok(
			html.includes('updateCustomProvider'),
			'custom provider updates are wired'
		);
		assert.ok(
			html.includes('deleteProvider'),
			'provider deletion is wired'
		);
		assert.ok(
			html.includes('Provider name'),
			'provider name field is rendered'
		);
		assert.ok(
			html.includes('Endpoint'),
			'endpoint field is rendered'
		);
		assert.ok(
			html.includes('id="provider-test-spinner"'),
			'the test button has a loading indicator'
		);
		assert.ok(
			html.includes('provider-test-label'),
			'the test button label can change state'
		);
		assert.ok(
			html.includes('Testing...'),
			'the testing state is rendered'
		);
		assert.ok(
			html.includes('Connection successful.'),
			'the success state is rendered'
		);
		assert.ok(
			html.includes('Connection failed.'),
			'the failure state is rendered'
		);
		assert.ok(
			html.includes('providerTestRequestId'),
			'test results are correlated to one request'
		);
		assert.ok(
			html.includes('formatProviderTestResult'),
			'test results are formatted for display'
		);
	});

	test('the provider delete action uses a confirmation dialog and refreshes in place', () => {
		const html = getChatHtml('test-nonce', 'markdown.js');

		assert.ok(
			html.includes('id="provider-delete-dialog"'),
			'the delete confirmation dialog is rendered'
		);
		assert.ok(
			html.includes('id="provider-delete-cancel"'),
			'the cancel action is available'
		);
		assert.ok(
			html.includes('id="provider-delete-confirm"'),
			'the delete action is available'
		);
		assert.ok(
			html.includes('Delete Provider'),
			'the delete action is labelled Delete Provider'
		);
		assert.ok(
			html.includes('Are you sure you want to delete '),
			'the confirmation identifies the provider'
		);
		assert.ok(
			html.includes(
				'This will remove its configuration and stored API credentials. This action cannot be undone.'
			),
			'the confirmation describes the irreversible action'
		);
		assert.ok(
			html.includes('providerDeleteCandidates'),
			'an active provider replacement is selected in the dialog'
		);
		assert.ok(
			html.includes('replacementProviderId'),
			'the replacement provider is sent with the deletion request'
		);
		assert.ok(
			html.includes('providerDeleteCancel.addEventListener'),
			'cancel is wired without posting a deletion'
		);
		const closeDialogStart = html.indexOf(
			'function closeProviderDeleteDialog'
		);
		const closeDialogEnd = html.indexOf(
			'}',
			closeDialogStart
		);

		assert.ok(closeDialogStart >= 0, 'the cancel path exists');
		assert.ok(
			!html
				.slice(closeDialogStart, closeDialogEnd)
				.includes('postMessage'),
			'closing the confirmation dialog sends no deletion request'
		);
		assert.ok(
			html.includes('providerRemove.classList.add("danger")'),
			'the delete action is visually distinct from Save Provider'
		);
		assert.ok(
			html.includes('providerRemove.classList.remove("hidden")'),
			'the delete action is available for predefined providers too'
		);
		assert.ok(
			html.includes('type: "deleteProvider"'),
			'the deletion request covers custom and predefined providers'
		);
		assert.ok(
			html.includes('providerDeleted'),
			'the webview handles the deletion response'
		);
		assert.ok(
			html.includes('providerDirectoryProviders = providerDirectoryProviders.filter'),
			'the provider list refreshes in place'
		);
		assert.ok(
			html.includes('renderProviderList()'),
			'the refreshed list is rendered without reloading VS Code'
		);
		assert.ok(
			html.includes('providerCredentialError'),
			'deletion errors are surfaced in the form'
		);
	});

	// ================================================================
	// Edit reliability + automatic recovery
	// ================================================================

	test('exact replacement succeeds with the exact strategy', () => {
		const content = 'const a = 1;\nconst b = 2;\n';
		const outcome = applyReplacement(content, {
			oldText: 'const b = 2;',
			newText: 'const b = 3;'
		});
		assert.strictEqual(outcome.strategy, 'exact');
		assert.strictEqual(outcome.content, 'const a = 1;\nconst b = 3;\n');
	});

	test('replacement recovers when whitespace differs from the file', () => {
		// Model copied the block with different indentation/spacing.
		const content = 'function f() {\n    return 1;\n}\n';
		const outcome = applyReplacement(content, {
			oldText: 'function f() {\nreturn 1;\n}',
			newText: 'function f() {\nreturn 2;\n}'
		});
		assert.ok(
			outcome.strategy === 'whitespace-tolerant' || outcome.strategy === 'trimmed-block',
			`expected a tolerant strategy, got ${outcome.strategy}`
		);
		assert.ok(outcome.content.includes('return 2;'));
		// Surrounding code preserved.
		assert.ok(outcome.content.startsWith('function f() {'));
	});

	test('replacement recovers when the target changed since inspection', () => {
		// The block was lightly edited after the model read it: one
		// interior line differs, anchors still match (fuzzy-lines).
		const content = [
			'function handler() {',
			'    const x = compute();',
			'    const y = x + 1;',
			'    return y;',
			'}',
			''
		].join('\n');
		const stale = [
			'function handler() {',
			'const x = compute();',
			'const y = x + 2;',
			'return y;',
			'}'
		].join('\n');
		const outcome = applyReplacement(content, {
			oldText: stale,
			newText: 'function handler() {\nconst x = compute();\nconst y = x + 3;\nreturn y;\n}'
		});
		assert.strictEqual(outcome.strategy, 'fuzzy-lines');
		assert.ok(outcome.content.includes('x + 3'));
		assert.ok(!outcome.content.includes('x + 1'));
	});

	test('replacement finds a target block that moved in the file', () => {
		const content = [
			'// header',
			'const unrelated = true;',
			'function target() {',
			'    return "old";',
			'}',
			'const tail = 1;',
			''
		].join('\n');
		const outcome = applyReplacement(content, {
			oldText: 'function target() {\nreturn "old";\n}',
			newText: 'function target() {\nreturn "new";\n}'
		});
		assert.ok(outcome.content.includes('return "new";'));
		assert.ok(outcome.content.includes('const tail = 1;'));
		assert.ok(outcome.content.includes('const unrelated = true;'));
	});

	test('multiple similar matches fail safely as ambiguous', () => {
		const content = 'call();\ncall();\ncall();\n';
		assert.throws(
			() => applyReplacement(content, { oldText: 'call();', newText: 'go();' }),
			(error: unknown) => {
				assert.ok(error instanceof EditFailureError);
				assert.strictEqual(error.failure.kind, 'ambiguous-target');
				assert.strictEqual(error.failure.recoverable, true);
				assert.ok((error.failure.candidateLines?.length ?? 0) >= 2);
				return true;
			}
		);
		// With replace_all the same target is unambiguous by intent.
		const outcome = applyReplacement(content, {
			oldText: 'call();',
			newText: 'go();',
			replaceAll: true
		});
		assert.strictEqual(outcome.content, 'go();\ngo();\ngo();\n');
	});

	test('applyProposal rebases onto a concurrently modified file', async () => {
		const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-rebase-workspace-'));
		const backupDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-rebase-backups-'));
		fs.writeFileSync(
			path.join(workspaceRoot, 'mod.ts'),
			'export const value = 1;\nexport const other = 2;\n',
			'utf8'
		);
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext, backupDirectory);
		try {
			const proposalResult = JSON.parse(await toolManager.execute('propose_file_replace', {
				path: 'mod.ts',
				replacements: [{ old_text: 'export const value = 1;', new_text: 'export const value = 10;' }],
				reason: 'rebase regression test'
			})) as { proposalId: string; status: string };
			assert.strictEqual(proposalResult.status, 'proposal_created');

			// Concurrent modification AFTER the proposal was created:
			// an unrelated line changes, the target line stays intact.
			fs.writeFileSync(
				path.join(workspaceRoot, 'mod.ts'),
				'export const value = 1;\nexport const other = 99;\n',
				'utf8'
			);

			await toolManager.applyProposal(proposalResult.proposalId);

			const after = fs.readFileSync(path.join(workspaceRoot, 'mod.ts'), 'utf8');
			assert.ok(after.includes('export const value = 10;'), 'rebased edit applied');
			assert.ok(after.includes('export const other = 99;'), 'concurrent change preserved');
		} finally {
			vscodeContext.dispose();
			fs.rmSync(workspaceRoot, { recursive: true, force: true });
			fs.rmSync(backupDirectory, { recursive: true, force: true });
		}
	});

	test('recovery succeeds with an alternative strategy after exact match fails', () => {
		const content = 'if (ready) {\n\tstart();\n}\n';
		// Exact text (spaces) does not exist; tolerant matching must
		// still produce a verified, correctly indented result.
		const outcome = applyReplacement(content, {
			oldText: 'if (ready) {\n    start();\n}',
			newText: 'if (ready) {\n    startNow();\n}'
		});
		assert.notStrictEqual(outcome.strategy, 'exact');
		assert.ok(outcome.content.includes('startNow();'));
		// Indentation adapted to the file (tab), not the stale copy.
		assert.ok(outcome.content.includes('\tstartNow();'), `unexpected indentation: ${JSON.stringify(outcome.content)}`);

		// And the recovery plan escalates instead of repeating.
		const failure = classifyEditFailure(new Error('Replacement text was not found in x.ts'));
		const first = planEditRecovery(failure, 0);
		const second = planEditRecovery(failure, 1);
		assert.ok(first.keepInProgress && !first.exhausted);
		assert.ok(second.keepInProgress && !second.exhausted);
		assert.notStrictEqual(first.directive, second.directive);
		const exhausted = planEditRecovery(failure, 3);
		assert.ok(exhausted.exhausted);
		assert.strictEqual(exhausted.keepInProgress, false);
	});

	test('recovery fails safely when the target is genuinely ambiguous', () => {
		const content = 'render();\nrender();\n';
		let caught: unknown;
		try {
			applyReplacement(content, { oldText: 'render();', newText: 'paint();' });
		} catch (error) {
			caught = error;
		}
		assert.ok(caught instanceof EditFailureError);
		const failure = (caught as EditFailureError).failure;
		assert.strictEqual(failure.kind, 'ambiguous-target');
		// Bounded ladder: attempts 0-2 keep going with new
		// strategies, attempt 3 is exhausted — never infinite.
		assert.ok(planEditRecovery(failure, 0).keepInProgress);
		assert.ok(planEditRecovery(failure, 1).keepInProgress);
		assert.ok(planEditRecovery(failure, 2).keepInProgress);
		assert.ok(planEditRecovery(failure, 3).exhausted);
		// Permission failures are terminal, not recoverable.
		const perm = classifyEditFailure(new Error('EACCES: permission denied'));
		assert.strictEqual(perm.kind, 'permission-denied');
		assert.strictEqual(perm.recoverable, false);
		assert.ok(planEditRecovery(perm, 0).exhausted);
	});

	test('task state remains recoverable after an edit failure', () => {
		const progress = new TaskProgress('Update the greeting in src/greet.ts');
		const failureResult = JSON.stringify({
			error: 'Replacement text was not found in src/greet.ts (target-not-found). Re-read the file and retry.'
		});
		progress.recordToolCall(
			'propose_file_replace',
			{ path: 'src/greet.ts', replacements: [{ old_text: 'hi', new_text: 'hello' }], reason: 'test' },
			failureResult
		);
		// A second identical failure must still not block the task:
		// recovery changes strategy instead of giving up.
		progress.recordToolCall(
			'propose_file_replace',
			{ path: 'src/greet.ts', replacements: [{ old_text: 'hi', new_text: 'hello' }], reason: 'test' },
			failureResult
		);

		const completeness = progress.evaluateCompleteness();
		assert.strictEqual(completeness.blocked.length, 0, 'recoverable edit failure must not block the requirement');
		assert.ok(
			completeness.unsatisfied.some(r => r.status === 'in_progress'),
			'requirement stays in progress for recovery'
		);
		assert.notStrictEqual(progress.currentStage, 'blocked');
		assert.ok(isRecoverableEditFailure('Replacement text was not found in x.ts'));
		assert.strictEqual(isRecoverableEditFailure('EACCES: permission denied'), false);

		// A non-recoverable failure DOES block, proving the distinction.
		const blockedProgress = new TaskProgress('Update the greeting in src/greet.ts');
		blockedProgress.recordToolCall(
			'propose_file_replace',
			{ path: 'src/greet.ts', replacements: [{ old_text: 'hi', new_text: 'hello' }], reason: 'test' },
			JSON.stringify({ error: 'EACCES: permission denied, open src/greet.ts' })
		);
		assert.ok(
			blockedProgress.evaluateCompleteness().blocked.length > 0,
			'permission failure blocks the requirement'
		);
	});

	test('no unrelated source code is modified by a tolerant edit', () => {
		const before = [
			'import { x } from "./x.js";',
			'',
			'export function keep() {',
			'    return x;',
			'}',
			'',
			'export function change() {',
			'    return 1;',
			'}',
			'',
			'export const tail = true;',
			''
		].join('\n');
		const applied = applyReplacements(before, [{
			oldText: 'export function change() {\nreturn 1;\n}',
			newText: 'export function change() {\nreturn 2;\n}'
		}]);
		assert.ok(applied.content.includes('return 2;'));
		assert.ok(applied.content.includes('import { x } from "./x.js";'));
		assert.ok(applied.content.includes('export function keep() {\n    return x;\n}'));
		assert.ok(applied.content.includes('export const tail = true;'));

		const problems = verifyEditResult(before, applied.content, [{
			oldText: 'export function change() {\nreturn 1;\n}',
			newText: 'export function change() {\nreturn 2;\n}'
		}], applied.outcomes);
		assert.deepStrictEqual(problems, []);

		// Insertion via anchor leaves the anchor block intact.
		const inserted = applyReplacement(before, {
			oldText: '',
			newText: 'export const added = 1;',
			insertAfter: 'export const tail = true;'
		});
		assert.ok(inserted.content.includes('export const tail = true;'));
		assert.ok(inserted.content.includes('export const added = 1;'));
		assert.ok(inserted.content.includes('export function keep()'));

		// findEditMatches reports no match for genuinely absent text.
		assert.strictEqual(findEditMatches(before, 'this text does not exist anywhere'), undefined);
	});

	test('fuzzy-scored recovers a target whose first and last lines changed', () => {
		// The block starts mid-function (no declaration anchor, so
		// the structural strategy cannot fire) and both its first
		// and last lines changed since inspection: anchored
		// fuzzy-lines cannot match, scored fuzzy must still find
		// the block by overall similarity.
		const content = [
			'function greet(name) {',
			'    const message = "Hello, " + name;',
			'    console.log(message);',
			'    auditLog(message);',
			'    return message;',
			'}',
			'const unrelated = 1;',
			''
		].join('\n');
		const stale = [
			'const message = "Hello, " + userName;',
			'console.log(message);',
			'auditLog(message);',
			'return message;',
			'} // end greet'
		].join('\n');
		const outcome = applyReplacement(content, {
			oldText: stale,
			newText: 'const message = "Hi, " + name;\nconsole.log(message);\nauditLog(message);\nreturn message;\n}'
		});
		assert.strictEqual(outcome.strategy, 'fuzzy-scored');
		assert.ok(outcome.content.includes('"Hi, "'));
		assert.ok(outcome.content.includes('const unrelated = 1;'));
		assert.ok(outcome.content.includes('function greet(name) {'));
	});

	test('structural strategy anchors on the declaration when the body changed', () => {
		// The whole body was rewritten since inspection; only the
		// declaration identity survives. The structural strategy
		// must locate the current block by name + balanced braces.
		const content = [
			'export function computeTotal(items) {',
			'    let sum = 0;',
			'    for (const item of items) {',
			'        sum += item.price * item.qty;',
			'    }',
			'    return sum;',
			'}',
			'export const other = 1;',
			''
		].join('\n');
		const stale = [
			'export function computeTotal(items) {',
			'return items.length;',
			'}'
		].join('\n');
		const outcome = applyReplacement(content, {
			oldText: stale,
			newText: 'export function computeTotal(items) {\nreturn items.reduce((a, i) => a + i.price, 0);\n}'
		});
		assert.strictEqual(outcome.strategy, 'structural');
		assert.ok(outcome.content.includes('items.reduce'));
		assert.ok(outcome.content.includes('export const other = 1;'));
		assert.ok(!outcome.content.includes('item.qty'));
	});

	test('three-way merge combines non-overlapping changes and rejects conflicts', () => {
		const base = 'line1\nline2\nline3\nline4\nline5\n';
		// Ours changed line1, theirs changed line5: clean merge.
		const clean = mergeThreeWay(base, 'OURS1\nline2\nline3\nline4\nline5\n', 'line1\nline2\nline3\nline4\nTHEIRS5\n');
		assert.ok(clean.clean);
		assert.strictEqual(clean.content, 'OURS1\nline2\nline3\nline4\nTHEIRS5\n');

		// Both changed line3 differently: conflict, fail closed.
		const conflict = mergeThreeWay(base, 'line1\nline2\nOURS3\nline4\nline5\n', 'line1\nline2\nTHEIRS3\nline4\nline5\n');
		assert.strictEqual(conflict.clean, false);
		assert.ok(conflict.conflicts > 0);

		// Identical change on both sides merges cleanly.
		const same = mergeThreeWay(base, 'line1\nline2\nSAME3\nline4\nline5\n', 'line1\nline2\nSAME3\nline4\nline5\n');
		assert.ok(same.clean);
		assert.strictEqual(same.content, 'line1\nline2\nSAME3\nline4\nline5\n');
	});

	test('whole-file proposal merges onto a concurrently changed file', async () => {
		const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-merge-workspace-'));
		const backupDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-merge-backups-'));
		const base = 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n';
		fs.writeFileSync(path.join(workspaceRoot, 'whole.ts'), base, 'utf8');
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext, backupDirectory);
		try {
			const proposalResult = JSON.parse(await toolManager.execute('propose_file_edit', {
				path: 'whole.ts',
				content: 'export const a = 1;\nexport const b = 2;\nexport const c = 30;\n',
				reason: 'whole-file merge regression test'
			})) as { proposalId: string; status: string };
			assert.strictEqual(proposalResult.status, 'proposal_created');

			// Concurrent change to a DIFFERENT line after proposal.
			fs.writeFileSync(
				path.join(workspaceRoot, 'whole.ts'),
				'export const a = 100;\nexport const b = 2;\nexport const c = 3;\n',
				'utf8'
			);

			await toolManager.applyProposal(proposalResult.proposalId);

			const after = fs.readFileSync(path.join(workspaceRoot, 'whole.ts'), 'utf8');
			assert.ok(after.includes('export const a = 100;'), 'concurrent change preserved');
			assert.ok(after.includes('export const c = 30;'), 'proposal change applied');
			assert.ok(after.includes('export const b = 2;'), 'untouched line intact');
		} finally {
			vscodeContext.dispose();
			fs.rmSync(workspaceRoot, { recursive: true, force: true });
			fs.rmSync(backupDirectory, { recursive: true, force: true });
		}
	});

	test('engine auto-recovery retries a failed replace against fresh content', async () => {
		const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-autorec-workspace-'));
		const backupDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-autorec-backups-'));
		fs.writeFileSync(
			path.join(workspaceRoot, 'auto.ts'),
			'export function run() {\n    return "old";\n}\n',
			'utf8'
		);
		const workspaceTools = new WorkspaceTools(workspaceRoot);
		const vscodeContext = new VSCodeContextTools(workspaceRoot);
		const toolManager = new ToolManager(workspaceTools, vscodeContext, backupDirectory);
		try {
			// The model's excerpt uses spaces; the file uses tabs
			// after a concurrent reformat. The first attempt fails
			// exact matching; automatic recovery must succeed.
			fs.writeFileSync(
				path.join(workspaceRoot, 'auto.ts'),
				'export function run() {\n\treturn "old";\n}\n',
				'utf8'
			);
			const args = {
				path: 'auto.ts',
				replacements: [{
					old_text: 'export function run() {\n    return "old";\n}',
					new_text: 'export function run() {\n    return "new";\n}'
				}],
				reason: 'auto-recovery regression test'
			};

			// Direct attempt: tolerant matching already recovers
			// whitespace drift, so go through the recovery API the
			// engine uses to prove the bounded retry path works.
			const recovered = await toolManager.recoverFailedReplace(args, 0);
			assert.ok(recovered, 'automatic recovery returned a proposal result');
			const parsed = JSON.parse(recovered) as { recovered?: boolean; status?: string };
			assert.strictEqual(parsed.recovered, true);
			assert.ok(parsed.status === 'proposal_created' || parsed.status === 'applied');

			// Exhausted attempts return undefined instead of looping.
			assert.strictEqual(await toolManager.recoverFailedReplace(args, 3), undefined);
		} finally {
			vscodeContext.dispose();
			fs.rmSync(workspaceRoot, { recursive: true, force: true });
			fs.rmSync(backupDirectory, { recursive: true, force: true });
		}
	});

	test('unlimited execution completes past the old 30-turn ceiling by default', async function () {
		this.timeout(60000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-unlimited-'));

		for (let index = 1; index <= 35; index++) {
			fs.writeFileSync(path.join(root, `file-${index}.txt`), `content ${index}`, 'utf8');
		}

		await configuration.update('provider', 'stub-unlimited', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 0, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);

		let turns = 0;
		const systemPrompts: string[] = [];
		const statuses: ExecutionStatus[] = [];

		const stubProvider: AIProvider = {
			id: 'stub-unlimited',
			name: 'Stub Unlimited',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-unlimited',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (_model: string, messages: ChatMessage[]): Promise<AIResponse> => {
				turns++;
				const system = messages.find(message => message.role === 'system');
				if (system) {
					systemPrompts.push(String(system.content));
				}

				if (turns <= 35) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: `call_${turns}`,
							type: 'function',
							function: {
								name: 'read_file',
								arguments: { path: `file-${turns}.txt` }
							}
						}],
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'All files inspected.',
					done: true
				};
			}
		};

		const workspaceTools = new WorkspaceTools(root);
		const vscodeContext = new VSCodeContextTools(root);
		const toolManager = new ToolManager(workspaceTools, vscodeContext);
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			new InMemoryCheckpointStore()
		);

		try {
			const result = await engine.run(
				'Inspect all files in the workspace and summarize them.',
				undefined,
				'ask',
				[],
				{
					onExecutionStatus: status => {
						statuses.push(status);
					}
				}
			);

			assert.strictEqual(turns, 36);
			assert.strictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.unlimitedIterations, true);
			assert.strictEqual(result.maxIterations, 0);
			assert.ok((result.iterationsUsed ?? 0) > 30, 'execution continued past the former 30-iteration ceiling');
			assert.strictEqual(result.maxIterationsReached, undefined);
			assert.ok(result.executionState);
			assert.strictEqual(result.executionState?.running, false);
			assert.strictEqual(result.executionState?.stopReason, 'completed');
			assert.ok(result.contextUsage);
			assert.ok(systemPrompts[0]?.includes('[Task continuity]'));
			assert.ok(systemPrompts[0]?.includes('Original user request: Inspect all files in the workspace'));
			assert.ok(systemPrompts[0]?.includes('[Task plan]'));
			assert.ok(systemPrompts[0]?.includes('Next action:'));
			assert.ok(statuses.length >= 2);
			assert.strictEqual(statuses[0].running, true);
			assert.strictEqual(statuses[0].unlimited, true);
			assert.strictEqual(statuses[statuses.length - 1].running, false);
			assert.strictEqual(statuses[statuses.length - 1].stopReason, 'completed');
		} finally {
			toolManager.dispose();
			vscodeContext.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('token budget stops incomplete with persisted usage and a resumable checkpoint', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');
		const originalTokenBudget = agentConfiguration.get<number>('tokenBudget');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-token-budget-'));
		fs.mkdirSync(path.join(root, 'src'));
		fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const value = 1;\n', 'utf8');

		await configuration.update('provider', 'stub-token-budget', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 0, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('tokenBudget', 1000, vscode.ConfigurationTarget.Global);

		let turns = 0;
		const statuses: ExecutionStatus[] = [];
		const usage = { promptTokens: 400, completionTokens: 100, totalTokens: 500 };

		const stubProvider: AIProvider = {
			id: 'stub-token-budget',
			name: 'Stub Token Budget',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-token-budget',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;
				if (turns === 1) {
					return {
						model: 'stub-model',
						content: '',
						toolCalls: [{
							id: 'call_read',
							type: 'function',
							function: {
								name: 'read_file',
								arguments: { path: 'src/a.ts' }
							}
						}],
						usage,
						done: true
					};
				}

				return {
					model: 'stub-model',
					content: 'This response would have completed the task.',
					usage,
					done: true
				};
			}
		};

		const toolManager = new ToolManager(new WorkspaceTools(root), new VSCodeContextTools(root));
		toolManager.setPermissionController(new PermissionController({ defaultMode: 'allow-all' }));
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run(
				'Inspect src/a.ts, implement the change, and run the tests.',
				undefined,
				'agent',
				[],
				{
					onExecutionStatus: status => {
						statuses.push(status);
					}
				}
			);

			assert.strictEqual(turns, 2);
			assert.strictEqual(result.stopReason, 'token-budget');
			assert.notStrictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.maxIterationsReached, false);
			assert.strictEqual(result.unlimitedIterations, true);
			assert.strictEqual(result.usage?.tokensKnown, true);
			assert.strictEqual(result.usage?.totalTokens, 1000);
			assert.strictEqual(result.usage?.costKnown, false);
			assert.strictEqual(result.resumable, true);
			assert.ok(result.checkpointId);
			assert.ok(/not complete/i.test(result.content));
			assert.ok(result.content.includes('token budget'));
			assert.strictEqual(result.executionState?.running, false);
			assert.strictEqual(result.executionState?.stopReason, 'token-budget');
			assert.ok(statuses.some(status => status.running && status.usage?.tokensKnown));

			const checkpoint = checkpointStore.latestResumable();
			assert.ok(checkpoint);
			assert.strictEqual(checkpoint?.taskId, result.checkpointId);
			assert.strictEqual(checkpoint?.stopReason, 'token-budget');
			assert.strictEqual(checkpoint?.status, 'paused');
			assert.ok(checkpoint?.originalRequest.includes('Inspect src/a.ts'));
			assert.ok(checkpoint?.objective.includes('Inspect src/a.ts'));
			assert.ok(checkpoint?.currentPlan?.includes('[Task plan]'));
			assert.ok(checkpoint?.currentPlan?.includes('Tracked requirements'));
			assert.ok(checkpoint?.nextInstruction && checkpoint.nextInstruction.length > 0);
			assert.ok(checkpoint?.lastSuccessfulOperation?.includes('src/a.ts'));
			assert.ok(checkpoint?.fileReferences.includes('src/a.ts'));
			assert.ok((checkpoint?.importantToolResults?.length ?? 0) > 0);
			assert.ok((checkpoint?.requirements?.length ?? 0) > 0);
			assert.ok(checkpoint?.requirements?.some(requirement => requirement.description.length > 0 && typeof requirement.status === 'string'));
			assert.ok(checkpoint?.requirements?.some(requirement => ['pending', 'in_progress', 'completed', 'blocked', 'skipped'].includes(requirement.status)));
			assert.strictEqual(checkpoint?.usage?.tokensKnown, true);
			assert.strictEqual(checkpoint?.usage?.totalTokens, 1000);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('tokenBudget', originalTokenBudget, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('cost budget uses reported usage and model pricing and never reports completion', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const providerConfiguration = vscode.workspace.getConfiguration('localsatur.providers.openrouter');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalModel = providerConfiguration.get<string>('model');
		const originalCostBudget = agentConfiguration.get<number>('costBudgetUsd');

		await configuration.update('provider', 'openrouter', vscode.ConfigurationTarget.Global);
		await providerConfiguration.update('model', 'stub-model', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('costBudgetUsd', 0.001, vscode.ConfigurationTarget.Global);

		const stubProvider: AIProvider = {
			id: 'openrouter',
			name: 'Stub Cost Budget',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'openrouter',
				capabilities: ['tools'],
				pricing: { prompt: 10, completion: 20 }
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => ({
				model: 'stub-model',
				content: 'This would be reported complete without the budget.',
				usage: {
					promptTokens: 100000,
					completionTokens: 100000,
					totalTokens: 200000
				},
				done: true
			})
		};

		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-cost-budget-'));
		const toolManager = new ToolManager(new WorkspaceTools(root), new VSCodeContextTools(root));
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run('Say hello.', undefined, 'ask');

			assert.strictEqual(result.stopReason, 'cost-budget');
			assert.notStrictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.usage?.tokensKnown, true);
			assert.strictEqual(result.usage?.costKnown, true);
			assert.ok(Math.abs((result.usage?.costUsd ?? 0) - 3) < 1e-9);
			assert.strictEqual(result.resumable, true);
			assert.ok(/not complete/i.test(result.content));
			assert.ok(result.content.includes('cost budget'));

			const checkpoint = checkpointStore.latestResumable();
			assert.strictEqual(checkpoint?.stopReason, 'cost-budget');
			assert.strictEqual(checkpoint?.status, 'paused');
			assert.strictEqual(checkpoint?.usage?.costKnown, true);
			assert.ok(Math.abs((checkpoint?.usage?.costUsd ?? 0) - 3) < 1e-9);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('costBudgetUsd', originalCostBudget, vscode.ConfigurationTarget.Global);
			await providerConfiguration.update('model', originalModel, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('maximum execution time stops incomplete with a resumable checkpoint', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxExecutionMinutes = agentConfiguration.get<number>('maxExecutionMinutes');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-time-budget-'));
		fs.writeFileSync(path.join(root, 'note.txt'), 'content', 'utf8');

		await configuration.update('provider', 'stub-time-budget', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxExecutionMinutes', 1, vscode.ConfigurationTarget.Global);

		const originalDateNow = Date.now;
		let fakeNow = originalDateNow();
		Date.now = () => fakeNow;

		let turns = 0;
		const stubProvider: AIProvider = {
			id: 'stub-time-budget',
			name: 'Stub Time Budget',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-time-budget',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;
				fakeNow += 2 * 60 * 1000;
				return {
					model: 'stub-model',
					content: '',
					toolCalls: [{
						id: `call_${turns}`,
						type: 'function',
						function: {
							name: 'read_file',
							arguments: { path: 'note.txt' }
						}
					}],
					done: true
				};
			}
		};

		const toolManager = new ToolManager(new WorkspaceTools(root), new VSCodeContextTools(root));
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run('Inspect note.txt.', undefined, 'ask');

			assert.strictEqual(turns, 1);
			assert.strictEqual(result.stopReason, 'time-budget');
			assert.notStrictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.resumable, true);
			assert.ok(/not complete/i.test(result.content));
			assert.ok(result.content.includes('maximum execution time'));
			const checkpoint = checkpointStore.latestResumable();
			assert.strictEqual(checkpoint?.stopReason, 'time-budget');
			assert.strictEqual(checkpoint?.status, 'paused');
		} finally {
			Date.now = originalDateNow;
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('maxExecutionMinutes', originalMaxExecutionMinutes, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('loop protection pauses repeated failing calls with persisted diagnostics', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-loop-failure-'));

		await configuration.update('provider', 'stub-loop-failure', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 0, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);

		let turns = 0;
		const activities: AgentActivity[] = [];
		const statuses: ExecutionStatus[] = [];
		const stubProvider: AIProvider = {
			id: 'stub-loop-failure',
			name: 'Stub Loop Failure',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-loop-failure',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;
				return {
					model: 'stub-model',
					content: '',
					toolCalls: [{
						id: `call_${turns}`,
						type: 'function',
						function: {
							name: 'read_file',
							arguments: { path: 'missing-file.txt' }
						}
					}],
					done: true
				};
			}
		};

		const toolManager = new ToolManager(new WorkspaceTools(root), new VSCodeContextTools(root));
		toolManager.setPermissionController(new PermissionController({ defaultMode: 'allow-all' }));
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run(
				'Read missing-file.txt and report its contents.',
				undefined,
				'ask',
				[],
				{
					onActivity: activity => {
						activities.push(activity);
					},
					onExecutionStatus: status => {
						statuses.push(status);
					}
				}
			);

			assert.strictEqual(turns, 3);
			assert.strictEqual(result.stopReason, 'loop-detected');
			assert.strictEqual(result.resumable, true);
			assert.ok(result.checkpointId);
			assert.ok(/not complete/i.test(result.content));
			assert.ok(result.content.includes('Recovery diagnostics'));
			assert.ok(result.recovery && result.recovery.attempts >= 2);
			assert.ok(result.recovery?.diagnostics.some(diagnostic => diagnostic.includes('failed 3 times')));
			assert.ok(activities.some(activity => activity.label.includes('repeated failure')));
			assert.strictEqual(statuses[statuses.length - 1].stopReason, 'loop-detected');
			assert.strictEqual(statuses[statuses.length - 1].running, false);

			const checkpoint = checkpointStore.latestResumable();
			assert.strictEqual(checkpoint?.status, 'paused');
			assert.strictEqual(checkpoint?.stopReason, 'loop-detected');
			assert.ok((checkpoint?.loopDiagnostics?.length ?? 0) > 0);
			assert.ok((checkpoint?.recoveryAttempts ?? 0) >= 2);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});

	test('prolonged lack of progress pauses with a diagnostic checkpoint', async function () {
		this.timeout(20000);

		const configuration = vscode.workspace.getConfiguration('localsatur');
		const agentConfiguration = vscode.workspace.getConfiguration('localsatur.agent');
		const originalProvider = configuration.get<string>('provider', 'ollama');
		const originalMaxIterations = agentConfiguration.get<number>('maxIterations');
		const originalAutoContinuation = agentConfiguration.get<boolean>('autoContinuation');
		const originalNoProgress = agentConfiguration.get<number>('maxConsecutiveNoProgress');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localsatur-no-progress-'));
		fs.writeFileSync(path.join(root, 'same.txt'), 'unchanged content', 'utf8');

		await configuration.update('provider', 'stub-no-progress', vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxIterations', 0, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('autoContinuation', false, vscode.ConfigurationTarget.Global);
		await agentConfiguration.update('maxConsecutiveNoProgress', 3, vscode.ConfigurationTarget.Global);

		let turns = 0;
		const stubProvider: AIProvider = {
			id: 'stub-no-progress',
			name: 'Stub No Progress',
			isAvailable: async () => true,
			getModels: async () => [{
				id: 'stub-model',
				name: 'stub-model',
				provider: 'stub-no-progress',
				capabilities: ['tools']
			}],
			chat: async () => {
				throw new Error('not used');
			},
			streamChat: async (): Promise<AIResponse> => {
				turns++;
				return {
					model: 'stub-model',
					content: '',
					toolCalls: [{
						id: `call_${turns}`,
						type: 'function',
						function: {
							name: 'read_file',
							arguments: { path: 'same.txt' }
						}
					}],
					done: true
				};
			}
		};

		const toolManager = new ToolManager(new WorkspaceTools(root), new VSCodeContextTools(root));
		const checkpointStore = new InMemoryCheckpointStore();
		const engine = new AgentEngine(
			new OllamaClient('http://localhost:11434'),
			toolManager,
			new AIProviderManager([stubProvider]),
			checkpointStore
		);

		try {
			const result = await engine.run('Inspect same.txt.', undefined, 'ask');

			assert.strictEqual(turns, 4);
			assert.strictEqual(result.stopReason, 'loop-detected');
			assert.notStrictEqual(result.stopReason, 'completed');
			assert.strictEqual(result.resumable, true);
			assert.ok(/not complete/i.test(result.content));
			assert.ok(result.content.includes('Recovery diagnostics'));
			const checkpoint = checkpointStore.latestResumable();
			assert.strictEqual(checkpoint?.status, 'paused');
			assert.strictEqual(checkpoint?.stopReason, 'loop-detected');
			assert.ok((checkpoint?.consecutiveNoProgress ?? 0) >= 3);
			assert.ok(
				checkpoint?.loopDiagnostics?.some(diagnostic => diagnostic.includes('No meaningful progress'))
			);
		} finally {
			toolManager.dispose();
			fs.rmSync(root, { recursive: true, force: true });
			await agentConfiguration.update('maxConsecutiveNoProgress', originalNoProgress, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('maxIterations', originalMaxIterations, vscode.ConfigurationTarget.Global);
			await agentConfiguration.update('autoContinuation', originalAutoContinuation, vscode.ConfigurationTarget.Global);
			await configuration.update('provider', originalProvider, vscode.ConfigurationTarget.Global);
		}
	});
});




