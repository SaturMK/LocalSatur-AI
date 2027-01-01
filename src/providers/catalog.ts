/**
 * Provider catalog.
 *
 * One definition per provider powers three things:
 *
 * 1. registration (which adapter, base URL and auth mode to use),
 * 2. the credential directory in the webview (category, description,
 *    logo tile, status), and
 * 3. endpoint/auth validation in the credential service.
 *
 * Existing provider ids (`ollama`, `openrouter`, `nvidia`, `requesty`,
 * `opencode`) are preserved so saved settings and selected models keep
 * working.
 */

export type ProviderCategory =
    | "major"
    | "gateway"
    | "inference"
    | "local"
    | "devtools"
    | "custom";

export type ProviderAuthMode =
    | "api-key"
    | "endpoint"
    | "cli";

/**
 * Wire protocol used by the adapter.
 *
 * - `openai`: OpenAI-compatible `/models` and `/chat/completions`.
 * - `anthropic`: native Messages API.
 * - `ollama`: native Ollama API.
 * - `opencode`: delegated CLI.
 */
export type ProviderProtocol =
    | "openai"
    | "anthropic"
    | "ollama"
    | "opencode";

export interface ProviderDefinition {
    id: string;
    name: string;
    /** Stable identifier shown under the provider name. */
    identifier: string;
    description: string;
    category: ProviderCategory;
    authMode: ProviderAuthMode;
    protocol: ProviderProtocol;
    /** Endpoint field is shown and editable in the credential form. */
    supportsEndpoint: boolean;
    /** Default endpoint; undefined when the adapter derives it. */
    defaultBaseUrl?: string;
    /** Local endpoints usually need no API key. */
    apiKeyOptional?: boolean;
    /** Two-letter monogram rendered in the provider tile. */
    logo: string;
    docsUrl?: string;
    /** Model ids used when the provider's /models endpoint fails. */
    fallbackModels?: string[];
    local?: boolean;
}

export const PROVIDER_CATEGORY_LABELS: Record<
    ProviderCategory,
    string
> = {
    major: "Major AI",
    gateway: "Gateways",
    inference: "Inference",
    local: "Local AI",
    devtools: "Developer Tools",
    custom: "Custom"
};

export const PROVIDER_CATEGORY_ORDER: ProviderCategory[] =
    [
        "major",
        "inference",
        "local",
        "gateway",
        "devtools",
        "custom"
    ];

export const PROVIDER_CATALOG: ProviderDefinition[] = [
    // ------------------------------------------------------------
    // MAJOR AI
    // ------------------------------------------------------------
    {
        id: "openai",
        name: "OpenAI",
        identifier: "openai",
        description:
            "GPT and o-series models through the OpenAI API.",
        category: "major",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl: "https://api.openai.com/v1",
        logo: "OA",
        docsUrl: "https://platform.openai.com/api-keys"
    },
    {
        id: "anthropic",
        name: "Anthropic",
        identifier: "anthropic",
        description:
            "Claude models through the native Anthropic Messages API.",
        category: "major",
        authMode: "api-key",
        protocol: "anthropic",
        supportsEndpoint: true,
        defaultBaseUrl: "https://api.anthropic.com",
        logo: "AN",
        docsUrl: "https://console.anthropic.com/settings/keys"
    },
    {
        id: "gemini",
        name: "Google Gemini",
        identifier: "gemini",
        description:
            "Gemini models through Google's OpenAI-compatible endpoint.",
        category: "major",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://generativelanguage.googleapis.com/v1beta/openai",
        logo: "GE",
        docsUrl: "https://aistudio.google.com/app/apikey",
        fallbackModels: [
            "gemini-2.5-pro",
            "gemini-2.5-flash",
            "gemini-2.0-flash"
        ]
    },
    {
        id: "deepseek",
        name: "DeepSeek",
        identifier: "deepseek",
        description:
            "DeepSeek chat and reasoning models.",
        category: "major",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl: "https://api.deepseek.com/v1",
        logo: "DS",
        docsUrl: "https://platform.deepseek.com/api_keys"
    },

    // ------------------------------------------------------------
    // AI GATEWAYS
    // ------------------------------------------------------------
    {
        id: "openrouter",
        name: "OpenRouter",
        identifier: "openrouter",
        description:
            "Unified gateway to models from many providers.",
        category: "gateway",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://openrouter.ai/api/v1",
        logo: "OR",
        docsUrl: "https://openrouter.ai/keys"
    },
    {
        id: "requesty",
        name: "Requesty",
        identifier: "requesty",
        description:
            "Routing gateway with fallbacks and cost controls.",
        category: "gateway",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://router.requesty.ai/v1",
        logo: "RQ",
        docsUrl: "https://app.requesty.ai/api-keys"
    },

    // ------------------------------------------------------------
    // INFERENCE PROVIDERS
    // ------------------------------------------------------------
    {
        id: "nvidia",
        name: "NVIDIA NIM",
        identifier: "nvidia",
        description:
            "NVIDIA microservices for accelerated model inference.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://integrate.api.nvidia.com/v1",
        logo: "NV",
        docsUrl: "https://build.nvidia.com/"
    },
    {
        id: "groq",
        name: "Groq",
        identifier: "groq",
        description:
            "Low-latency inference on Groq hardware.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://api.groq.com/openai/v1",
        logo: "GQ",
        docsUrl: "https://console.groq.com/keys"
    },
    {
        id: "together",
        name: "Together AI",
        identifier: "together",
        description:
            "Open models hosted on Together AI infrastructure.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://api.together.xyz/v1",
        logo: "TA",
        docsUrl: "https://api.together.ai/settings/api-keys"
    },
    {
        id: "fireworks",
        name: "Fireworks AI",
        identifier: "fireworks",
        description:
            "Fast inference for open and fine-tuned models.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://api.fireworks.ai/inference/v1",
        logo: "FW",
        docsUrl: "https://fireworks.ai/account/api-keys"
    },
    {
        id: "cerebras",
        name: "Cerebras",
        identifier: "cerebras",
        description:
            "Wafer-scale inference with very high throughput.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://api.cerebras.ai/v1",
        logo: "CB",
        docsUrl: "https://cloud.cerebras.ai/"
    },
    {
        id: "siliconflow",
        name: "SiliconFlow",
        identifier: "siliconflow",
        description:
            "Chinese and open model inference platform.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "https://api.siliconflow.cn/v1",
        logo: "SF",
        docsUrl: "https://cloud.siliconflow.cn/account/ak"
    },
    {
        id: "freeai",
        name: "Free.ai",
        identifier: "freeai",
        description:
            "Free.ai models with OpenAI-compatible API.",
        category: "inference",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl: "https://api.free.ai/v1",
        logo: "FA",
        docsUrl: "https://free.ai/account/#api-keys"
    },
    // ------------------------------------------------------------
    // LOCAL AI
    // ------------------------------------------------------------
    {
        id: "ollama",
        name: "Ollama",
        identifier: "ollama",
        description:
            "Local models served by the Ollama runtime.",
        category: "local",
        authMode: "endpoint",
        protocol: "ollama",
        supportsEndpoint: true,
        defaultBaseUrl:
            "http://localhost:11434",
        apiKeyOptional: true,
        logo: "OL",
        local: true,
        docsUrl: "https://ollama.com/download"
    },
    {
        id: "lmstudio",
        name: "LM Studio",
        identifier: "lmstudio",
        description:
            "Local OpenAI-compatible server from LM Studio.",
        category: "local",
        authMode: "endpoint",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "http://localhost:1234/v1",
        apiKeyOptional: true,
        logo: "LM",
        local: true,
        docsUrl: "https://lmstudio.ai/docs/app/api"
    },
    {
        id: "vllm",
        name: "vLLM",
        identifier: "vllm",
        description:
            "Self-hosted vLLM OpenAI-compatible server.",
        category: "local",
        authMode: "endpoint",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl:
            "http://localhost:8000/v1",
        apiKeyOptional: true,
        logo: "VL",
        local: true,
        docsUrl: "https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html"
    },

    // ------------------------------------------------------------
    // DEVELOPER TOOLS
    // ------------------------------------------------------------
    {
        id: "opencode",
        name: "OpenCode CLI",
        identifier: "opencode",
        description:
            "Delegated command-line agent with its own tools and auth.",
        category: "devtools",
        authMode: "cli",
        protocol: "opencode",
        supportsEndpoint: false,
        logo: "OC",
        docsUrl: "https://opencode.ai/docs/"
    },

    // ------------------------------------------------------------
    // CUSTOM
    // ------------------------------------------------------------
    {
        id: "custom",
        name: "Custom OpenAI-Compatible API",
        identifier: "custom",
        description:
            "Any OpenAI-compatible endpoint, including self-hosted proxies.",
        category: "custom",
        authMode: "api-key",
        protocol: "openai",
        supportsEndpoint: true,
        defaultBaseUrl: "",
        logo: "CP",
        local: false
    }
];

export function getProviderDefinition(
    providerId: string
): ProviderDefinition | undefined {
    return PROVIDER_CATALOG.find(
        provider => provider.id === providerId
    );
}

export function getProviderCategoryLabel(
    category: ProviderCategory
): string {
    return PROVIDER_CATEGORY_LABELS[category];
}

/** Providers whose adapter is driven by the OpenAI-compatible class. */
export function isOpenAICompatible(
    definition: ProviderDefinition
): boolean {
    return definition.protocol === "openai";
}

/** Settings section used for non-secret provider options. */
export function getProviderSettingsSection(
    providerId: string
): string {
    return providerId === "ollama"
        ? "localsatur.ollama"
        : `localsatur.providers.${providerId}`;
}
