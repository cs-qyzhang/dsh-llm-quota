# 供应商适配

插件按「当前会话所选模型的 provider id」选择额度适配器。provider id 是 DSH 模型路由的名字，例如 profile 中 `llm-pi-ai.providers` 的键。插件不根据名称猜测供应商，而是读取 DSH 当前激活路由的实时配置。

## 支持的额度体系

| 供应商 | provider id 示例 | `kind` | 凭证引用 | 额度来源 |
| --- | --- | --- | --- | --- |
| DeepSeek 账号 | `deepseek-account` | `account` | DSH 账号登录 | `ctx.deepseekAccount.getBalance()` |
| DeepSeek API Key | `deepseek-official` | `deepseek` | 实时 `apiKeyEnv`（默认 `DEEPSEEK_API_KEY`） | `api.deepseek.com/user/balance` |
| Baseten | `baseten` | `baseten` | `BASETEN_API_KEY` | `api.baseten.co/v1/billing/usage_summary` |
| Fireworks AI | `fireworks` | `fireworks` | `FIREWORKS_API_KEY` | `/v1/accounts` + `/v1/accounts/{id}/billing/summary` |
| GLM Coding Plan | `zai`、`zai-coding-cn` | `glm` | 实时 `apiKeyEnv` / `nativeAuth.env` | `api.z.ai` / `open.bigmodel.cn` 的配额接口 |
| Kimi For Coding | `kimi-coding` | `kimi` | `KIMI_API_KEY` 或 profile 的 `apiKeyEnv` | `api.kimi.com/coding/v1/usages` |
| MiniMax M Plan | `minimax`、`minimax-cn` | `minimax` | `MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY` | `/v1/token_plan/remains` |
| Moonshot 开放平台 | `moonshotai`、`moonshotai-cn` | `moonshot` | `MOONSHOT_API_KEY` | `/v1/users/me/balance` |
| OpenRouter | `openrouter` | `openrouter` | `OPENROUTER_MANAGEMENT_KEY`（回退 `OPENROUTER_API_KEY`） | `/api/v1/credits`（回退 `/api/v1/key`） |
| Together AI | `together` | `together` | `TOGETHER_API_KEY` | `/v3/whoami` + `/v1/billing/usage` |
| Vercel AI Gateway | 指向 `ai-gateway.vercel.sh` 的路由 | `vercel-gateway` | `AI_GATEWAY_API_KEY` | `/v1/credits` |
| xAI | `xai` | `xai` | `XAI_MANAGEMENT_KEY`（Management Key） | `management-api.x.ai` 的账单接口 |
| Qwen Token Plan | `qwen-token-plan*` | `qwen` | `ALIBABA_CLOUD_ACCESS_KEY_ID` + `ALIBABA_CLOUD_ACCESS_KEY_SECRET`（阿里云 AccessKey） | ModelStudio `GenerateCLIAccessToken` + 阿里云百炼控制台网关 |
| Xiaomi MiMo | `xiaomi`、`xiaomi-token-plan-*` | `xiaomi-mimo` | `XIAOMI_API_KEY`（按量余额）/ Token Plan Key | `api.xiaomimimo.com/v1/platform/balance`、`token-plan-*.xiaomimimo.com/v1/platform/token_plan` |
| Radius | `radius` | `radius` | `RADIUS_API_KEY` | `/v1/organizations` + `/v1/organizations/{id}/billing` |
| Hugging Face | `huggingface` | `huggingface` | `HF_TOKEN` / `HUGGINGFACE_TOKEN` | `huggingface.co/api/settings/billing/usage-v2` |
| OpenCode Go | `opencode-go` | `opencode-go` | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` | `opencode.ai/inference/go/v1/usage` |
| GitHub Copilot | `github-copilot` | `github-copilot` | `COPILOT_GITHUB_TOKEN` / `GITHUB_TOKEN` | `api.github.com/copilot_internal/user` |
| Anthropic | `anthropic` | `anthropic` | `ANTHROPIC_ADMIN_KEY`（Admin Key） | `/v1/organizations/analytics/cost` |
| OpenAI | `openai` | `openai` | `OPENAI_ADMIN_KEY`（Admin Key） | `/v1/organization/costs` |
| Cloudflare Workers AI / AI Gateway | 指向 `api.cloudflare.com` / `gateway.ai.cloudflare.com` / `*.workers.dev` 的路由 | `cloudflare` | `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` | `/client/v4/accounts/{id}/ai-gateway/billing/*` |
| OpenAI Codex | `openai-codex` | `openai-codex` | `OPENAI_CODEX_TOKEN` + `OPENAI_CODEX_ACCOUNT_ID` | `chatgpt.com/backend-api/wham/usage` |

Baseten、Fireworks AI、Together AI 官方没有余额接口，插件显示的是**当月已用金额**（状态行「本月已用 $X」），不是余额或套餐百分比；Hugging Face、Anthropic、OpenAI 同属此类（Hugging Face 无金额时降级显示本月请求数）。

## 自动解析

每次请求按以下顺序解析：

1. `config.providers` 中的精确显式覆盖优先。
2. `deepseek-account` 使用 Host 账号服务。
3. 其他 provider 必须已在 `ctx.llm.listProviders()` 中激活，并能通过 `listConfigurableProviders()` 和 Loader 找到实时配置。
4. pi-ai 的显式 `profile.apiKeyEnv` 优先，缺省使用目录中的 `nativeAuth.env`；`profile.baseURL` 优先，缺省使用 `defaultBaseURL`。
5. DeepSeek API Key 使用自身实时 `apiKeyEnv`；`baseURL` 依次取实时 config、`DEEPSEEK_BASE_URL`、公开默认值。
6. 仅把下列已知 HTTPS 主机映射到固定额度端点：

| 实时推理主机 | 适配器 `kind` | 固定额度端点 |
| --- | --- | --- |
| `api.deepseek.com` | `deepseek` | `https://api.deepseek.com/user/balance` |
| `api.z.ai` | `glm` | `https://api.z.ai/api/monitor/usage/quota/limit` |
| `open.bigmodel.cn` | `glm` | `https://open.bigmodel.cn/api/monitor/usage/quota/limit` |
| `api.kimi.com` | `kimi` | `https://api.kimi.com/coding/v1/usages` |
| `api.minimax.io` | `minimax` | `https://api.minimax.io/v1/token_plan/remains` |
| `api.minimaxi.com` | `minimax` | `https://api.minimaxi.com/v1/token_plan/remains` |
| `api.minimax.cn` | `minimax` | `https://api.minimax.cn/v1/token_plan/remains` |
| `www.minimaxi.com` | `minimax` | `https://www.minimaxi.com/v1/token_plan/remains` |
| `api.moonshot.cn` | `moonshot` | `https://api.moonshot.cn/v1/users/me/balance` |
| `api.moonshot.ai` | `moonshot` | `https://api.moonshot.ai/v1/users/me/balance` |
| `openrouter.ai` | `openrouter` | `https://openrouter.ai/api/v1/credits` |
| `ai-gateway.vercel.sh` | `vercel-gateway` | `https://ai-gateway.vercel.sh/v1/credits` |
| `inference.baseten.co` | `baseten` | `https://api.baseten.co/v1/billing/usage_summary` |
| `api.fireworks.ai` | `fireworks` | `https://api.fireworks.ai/v1`（基地址，适配器补全路径） |
| `api.together.ai` | `together` | `https://api.together.ai/v1/billing/usage`（组织 id 经 `/v3/whoami` 发现） |
| `api.x.ai`、`management-api.x.ai` | `xai` | `https://management-api.x.ai`（基地址，走 Management Key） |
| `radius.pi.dev` | `radius` | `https://radius.pi.dev`（基地址，适配器补全组织与账单路径） |
| `router.huggingface.co` | `huggingface` | `https://huggingface.co/api/settings/billing/usage-v2` |
| `api.individual.githubcopilot.com`、`api.business.githubcopilot.com`、`api.enterprise.githubcopilot.com` | `github-copilot` | `https://api.github.com/copilot_internal/user` |
| `api.anthropic.com` | `anthropic` | `https://api.anthropic.com/v1/organizations/analytics/cost` |
| `api.openai.com` | `openai` | `https://api.openai.com/v1/organization/costs` |

因此，DSH 默认的 `zai-coding-cn` 会走 `open.bigmodel.cn`，而 `zai` 会走 `api.z.ai`。如果用户显式修改 `baseURL`，插件跟随修改后的已知主机，不复用旧端点缓存。

少数适配器不靠静态主机映射，而是在自己的 Provider 模块中实现可异步的 `route(context)`，按实时目录、profile 和 URL 匹配：`opencode-go` 只认 `opencode.ai` 下的 `/inference/go` 路径（纯 `/inference` 不解析），`openai-codex` 只认 `chatgpt.com` 下含 `/backend-api` 的路径，`cloudflare` 认 `api.cloudflare.com` / `gateway.ai.cloudflare.com` / `*.workers.dev`（账户 ID 是按凭证的，静态映射表达不了），`github-copilot` 也接受任意 `*.githubcopilot.com` 主机。部分模块内部的 `routeFor()` 只是该 Provider 的私有辅助函数，不是通用注册契约，新增供应商不应向 `resolve.js` 添加品牌分支。

小米 MiMo 的主机（`api.xiaomimimo.com` 与 `token-plan-*.xiaomimimo.com`）统一走专用适配器 `xiaomi-mimo`：按量余额用推理 Key 读账务 OpenAPI，Token Plan 额度用 provider 自己的 Key 调 Token Plan API；阿里云百炼 Token Plan 的主机（`token-plan.maas.qwencloudapi.com`、`token-plan.maas.qianwenaiapi.com` 与 `token-plan.*.maas.aliyuncs.com`）不能用推理 Key 查额度，改走控制台网关适配器 `qwen`。两者的细节见后文。

OAuth-only 路由按 provider 区分处理。MiMo、Qwen、xAI、Anthropic、OpenAI、GitHub Copilot、OpenAI Codex、OpenCode Go、Cloudflare 和 DeepSeek 的专用 `route()` 默认在 OAuth-only gate 之前尝试，以使用各自控制台或专用凭证；该行为由 `allowSpecialBeforeOAuth` 控制，可显式关闭。专用路由仍要求 DSH 中存在激活的目录和可用 profile，凭证缺失时返回适配器定义的缺失凭证原因。其余 OAuth-only 路由、未知代理、自托管地址和未激活 provider 均返回 `unsupported`，不向上游发送凭证。自定义代理可通过 `config.providers` 显式声明额度端点和凭证引用；显式覆盖在该 gate 之前处理。

## DeepSeek 账号（按量计费）

dsh 的 `deepseek-account` 路由使用账号登录，余额来自 DeepSeek Platform 的钱包，不是 API Key 的 `/user/balance`。

`ctx.deepseekAccount.getBalance()` 返回：

```json
{
  "status": "ready",
  "value": [{ "currency": "CNY", "balance": "65.2768280200000000" }],
  "bonusWallets": [{ "currency": "CNY", "balance": "0" }]
}
```

- `value` 是充值余额，`bonusWallets` 是赠送余额，两者分开。
- 插件把 CNY 钱包作为状态行的主金额，其余钱包在展开面板逐条列出。
- `status` 为 `failed` 属于临时失败：有旧成功余额时返回 `stale`，否则返回 `error`；返回 `null` 或账号未登录时返回 `signed-out` 并清除旧值。
- 调用需要 `AccountClientMetadata`：版本、locale、时区偏移。插件固定传客户端版本号、`zh_CN` 和本机时区偏移。

## DeepSeek API Key（按量计费）

凭证引用来自 DSH 实时 `apiKeyEnv`，默认为 `DEEPSEEK_API_KEY`：

```http
GET https://api.deepseek.com/user/balance
Authorization: Bearer <实时 apiKeyEnv 对应的 Key>
```

返回：

```json
{
  "is_available": true,
  "balance_infos": [
    {
      "currency": "CNY",
      "total_balance": "110.00",
      "granted_balance": "10.00",
      "topped_up_balance": "100.00"
    }
  ]
}
```

插件保留各钱包的 `total_balance`，优先选择 CNY 钱包，没有 CNY 时才取首个有效钱包；完全没有有效钱包会按临时失败处理。`is_available` 保留供展开面板显示状态。

## GLM Coding Plan

国际站使用 `api.z.ai`，DSH 默认的 `zai-coding-cn` 使用 `open.bigmodel.cn`；凭证来自实时 `apiKeyEnv` 或 `nativeAuth.env`：

```http
GET https://<实时已知主机>/api/monitor/usage/quota/limit
Authorization: Bearer <实时凭证引用对应的 Key>
```

返回（字段有裁剪）：

```json
{
  "code": 200,
  "success": true,
  "data": {
    "level": "lite",
    "limits": [
      { "type": "TIME_LIMIT", "unit": 5, "percentage": 0, "nextResetTime": 1793019108980 },
      { "type": "TOKENS_LIMIT", "unit": 3, "number": 5, "percentage": 0 }
    ]
  }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `data.level` | 套餐等级，显示为 `GLM Lite` / `GLM Pro` 等 |
| `TOKENS_LIMIT` + `unit: 3` | 5 小时额度 |
| `TOKENS_LIMIT` + `unit: 6` | 周额度 |
| `TIME_LIMIT` + `unit: 5` | Web Search / Reader / Zread 等月度工具额度，插件不显示 |
| `percentage` | **已用**百分比，剩余 = `100 - percentage` |
| `nextResetTime` | 下次重置时间，毫秒时间戳 |

注意：

- 当前账户可能只返回 `unit: 3`，没有 `unit: 6`。插件按实际存在的条目渲染，不补零。
- `unit` 缺失或出现新值时，按 `TOKENS_LIMIT` 的顺序兜底，但已知 `unit: 6` 不会成为 5 小时候选，两个窗口也不会引用同一条目；仅有 `unit: 6` 时只显示周额度。
- 如果存在 `usage` / `remaining` 而没有 `percentage`，插件用 `(usage - remaining) / usage` 计算已用比例。

## Kimi For Coding

DSH 原生环境引用为 `KIMI_API_KEY`；如果 profile 显式设置 `apiKeyEnv: KIMI_CODING_API_KEY`，插件与该设置保持一致：

```http
GET https://api.kimi.com/coding/v1/usages
Authorization: Bearer <实时凭证引用对应的 Key>
```

返回（字段有裁剪）：

```json
{
  "usages": {
    "limit_5h": { "used_ratio": 0.9309, "reset_time": "2026-10-24T11:30:21Z" },
    "limit_7d": { "used_ratio": 0.6607, "reset_time": "2026-10-30T02:30:22Z" },
    "limit_month_total": { "used_ratio": 0.21, "reset_time": "2026-12-01T00:00:00Z" }
  }
}
```

`usages` 按套餐按需携带窗口：

| 字段 | 含义 |
| --- | --- |
| `limit_5h` | 5 小时滚动窗口 |
| `limit_7d` | 周窗口；新套餐没有该条目 |
| `limit_month_total` | 月总额度 |
| `limit_month_code` | 月度 code 份额拆分，插件不展示 |
| `used_ratio` | 已用比例（0–1，可能为小数字符串） |
| `reset_time` | 窗口重置时间，ISO 8601 |

解析：`usages` 各窗口直接按 `used_ratio` 映射为 5 小时 / 周 / 月额度行；`usages` 无任何窗口时按临时失败处理。

注意：

- 新套餐没有周额度，面板只显示 5 小时与月额度行。
- `boosterWallet` 是加油包余额钱包，当前版本不展示。
- 这是 Kimi For Coding 的接口，不是 Moonshot 开放平台的 `/v1/users/me/balance`。后者只适合按量计费的 Moonshot API Key。

## MiniMax M Plan

DSH 的 `minimax` 与 `minimax-cn` 使用订阅 Key（`MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY`），额度按「prompt 次数」计算，分为动态 5 小时窗口与周窗口；M Plan（Go / Explore / Build）没有月度额度窗口。官方推理基地址为 `api.minimax.cn/anthropic`（国际 `api.minimax.io/anthropic`），额度端点固定为 `/v1/token_plan/remains`：

```http
GET https://api.minimax.io/v1/token_plan/remains
GET https://api.minimaxi.com/v1/token_plan/remains
GET https://api.minimax.cn/v1/token_plan/remains
Authorization: Bearer <实时凭证引用对应的 Key>
```

返回（字段有裁剪）：

```json
{
  "base_resp": { "status_code": 0, "status_msg": "success" },
  "model_remains": [
    {
      "model_name": "MiniMax-M2.5",
      "end_time": 1760018000000,
      "current_interval_total_count": 1500,
      "current_interval_usage_count": 1245,
      "current_interval_remaining_percent": 83,
      "weekly_end_time": 1760604800000,
      "current_weekly_total_count": 10000,
      "current_weekly_usage_count": 8000,
      "current_weekly_remaining_percent": 80
    }
  ]
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `current_interval_remaining_percent` | 服务器预算的 5 小时窗口**剩余**百分比（优先使用） |
| `current_interval_total_count` | 当前 5 小时窗口总额度 |
| `current_interval_usage_count` | 当前窗口**剩余**额度（字段名带 usage，但语义是剩余） |
| `current_weekly_remaining_percent` | 服务器预算的周窗口剩余百分比（优先使用） |
| `current_weekly_total_count` | 周窗口总额度 |
| `current_weekly_usage_count` | 周窗口**剩余**额度 |
| `end_time` / `weekly_end_time` | 窗口重置时间，毫秒时间戳 |
| `model_remains[].model_name` | 模型名；面板标题显示为 `MiniMax · <model>` |

注意：

- 已用比例 = `100 - remaining`；没有百分比字段时回退到 `(total - remaining) / total` 计算，不能把 `current_interval_usage_count` 当作已用次数。
- `model_remains` 的第一条有效条目是账号的规范额度状态，后续条目是视频等细分模型桶；插件只读取第一条能解析出窗口的条目。
- `base_resp.status_code` 非 0 的业务错误按临时失败处理；`missing-credential` 是终态，客户端显示「未配置 API Key」。

## Moonshot 开放平台（按量余额）

Moonshot 按量计费与 Kimi For Coding 是两套独立产品：`moonshotai` / `moonshotai-cn` 是开放平台余额，`kimi-coding` 是 Coding Plan。插件按推理主机区分，不会把余额数据挂到 Coding Plan 路由上。

```http
GET https://api.moonshot.cn/v1/users/me/balance
GET https://api.moonshot.ai/v1/users/me/balance
Authorization: Bearer <实时 MOONSHOT_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "code": 0,
  "data": {
    "available_balance": 49.58894,
    "voucher_balance": 46.58893,
    "cash_balance": 3.00001
  },
  "scode": "0x0",
  "status": true
}
```

- `available_balance` 是可用总额（现金 + 代金券），作为状态行主金额。
- `cash_balance` 显示为「充值余额」，`voucher_balance` 显示为「赠送余额」。
- `.cn` 主机按 CNY 显示，`.ai` 主机按 USD 显示。
- `code` 非 0 或 `status: false` 按业务错误处理；`missing-credential` 是终态，客户端显示「未配置 API Key」。

## OpenRouter（按量余额）

DSH 的 `openrouter` 路由默认使用 `https://openrouter.ai/api/v1`。`/api/v1/credits` 只接受 Management API Key（openrouter.ai → Settings → Management Keys 创建，与推理 Key 同为 `sk-or-v1-` 格式），凭证解析顺序为 `OPENROUTER_MANAGEMENT_KEY` / `OPENROUTER_MANAGEMENT_API_KEY` → `OPENROUTER_API_KEY`：

```http
GET https://openrouter.ai/api/v1/credits
Authorization: Bearer <Management Key 或推理 Key>
```

返回（字段有裁剪）：

```json
{
  "data": {
    "total_credits": 20,
    "total_usage": 4.5
  }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `data.total_credits` | 账户累计购买额度 |
| `data.total_usage` | 账户累计消耗 |

注意：

- 剩余额度 = `total_credits - total_usage`，最小为 0；币种固定为 USD。
- `total_credits` 缺失时按临时失败处理；`total_usage` 缺失按 0 处理。
- 普通推理 Key 查询 `/credits` 返回 401/403，插件自动回退 `GET /api/v1/key`：剩余额度取 `data.limit_remaining`，缺失时取 `effective_budget.remaining_usd` 或 `budgets[].remaining_usd`，`total_credits` / `total_usage` 对应 Key 的 `limit` 与已用差值。回退口径是单个 Key 的限额，不是账户级额度。

## Vercel AI Gateway（按量余额）

DSH 中把 Vercel AI Gateway 作为 provider 时，推理主机为 `ai-gateway.vercel.sh`，凭证引用通常是 `AI_GATEWAY_API_KEY`：

```http
GET https://ai-gateway.vercel.sh/v1/credits
Authorization: Bearer <实时凭证引用对应的 AI Gateway API Key>
```

返回（字段有裁剪）：

```json
{
  "balance": "95.50",
  "total_used": "4.50",
  "token_pass": { "remaining": "12.34", "resets_at": "2026-12-01T00:00:00.000Z" }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `balance` | API Key 所属团队的剩余 AI Gateway Credits，单位 USD，不含 Token Pass 额度 |
| `total_used` | 团队累计消耗，单位 USD |
| `token_pass` | Token Pass 订阅额度；无生效订阅为 `null` |
| `token_pass.remaining` | Token Pass 剩余（USD），用尽为 `"0"`，暂时不可读为 `null` |
| `token_pass.resets_at` | Token Pass 重置时间，ISO 8601 |

注意：

- 额度属于 API Key 所属团队，不需要额外传 team id。
- `balance` 缺失时按临时失败处理；`total_used` 缺失时不显示「已使用」。
- `token_pass` 存在时面板另显示一行「Token Pass 剩余」与重置时间；缺失或为 `null` 时不显示该行。
- Vercel 部署也可以使用 OIDC token，但本插件只读取 DSH 凭据库中的 API Key，不读取 `VERCEL_OIDC_TOKEN`。

## Baseten（本月已用）

Baseten 没有余额接口，`/v1/billing/usage_summary` 报告时间段内的费用拆分。插件查询当前 UTC 自然月并显示本月已用：

```http
GET https://api.baseten.co/v1/billing/usage_summary?start_date=<月初>&end_date=<次日>
Authorization: Bearer <实时 BASETEN_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "dedicated_usage": null,
  "training_usage": null,
  "model_apis_usage": { "subtotal": 3, "credits_used": 1, "total": 4 }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `total` | 该类别的总费用（USD），三个类别求和作为「本月已用」 |
| `credits_used` | 抵扣掉的赠送额度（USD），面板显示为「抵扣金额」 |
| `subtotal` | 扣除抵扣后的实付费用（USD），面板显示为「实付小计」 |

注意：

- 三个类别为 `dedicated_usage` / `training_usage` / `model_apis_usage`，为 `null` 表示该类别无用量，不是错误。
- `start_date` / `end_date` 是 UTC 时间，跨度不超过 31 天；插件用月初到次日，保证当天数据完整。
- 该接口也是 Management API 的一部分，普通推理 Key 即可调用（`Authorization: Bearer`，兼容旧式 `Api-Key`）。

## Fireworks AI（本月已用）

Fireworks 没有余额接口，插件用账单汇总显示当前 UTC 自然月的已产生费用。API Key 不绑定账号 id，需要先做账号发现：

```http
GET https://api.fireworks.ai/v1/accounts
Authorization: Bearer <实时 FIREWORKS_API_KEY>
```

再按账号查询账单（`endTime` 为排他边界，插件取次日以覆盖当天）：

```http
GET https://api.fireworks.ai/v1/accounts/<account_id>/billing/summary?startTime=<月初>&endTime=<次日>
Authorization: Bearer <实时 FIREWORKS_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "lineItems": [
    {
      "category": "Text Completion",
      "groupingValue": "accounts/fireworks/models/kimi-k2.6",
      "quantity": 1842301,
      "totalCost": { "currencyCode": "USD", "units": "12", "nanos": 340000000 }
    }
  ]
}
```

- `totalCost` 是 `typeMoney`：`units` 为整数美元、`nanos` 为 10^-9 美元；所有 `lineItems` 求和作为「本月已用」。
- 账号 `name` 形如 `accounts/my-account`，请求账单时取末段作为 `account_id`。
- 一个 Key 能看到多个账号时，插件把所有账号的账单求和，不做猜测或挑选。
- 配额接口 `/v1/accounts/{id}/quotas` 的 `monthly-spend-usd` 默认值是 9,999,999（等同不限额），不代表用户预算，插件因此不显示额度百分比。

## Together AI（本月已用）

Together 通过月度用量接口报告费用行项目。插件先从 `GET /v3/whoami` 发现 `organization.id`（可在 `config.providers` 用 `organizationId` 显式覆盖），随用量请求携带：

```http
GET https://api.together.ai/v3/whoami
Authorization: Bearer <实时 TOGETHER_API_KEY>
```

```http
GET https://api.together.ai/v1/billing/usage?month=<YYYY-MM>&organization_id=<org-id>
Authorization: Bearer <实时 TOGETHER_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "object": "list",
  "billing_period": "2026-06",
  "currency": "USD",
  "data": [
    {
      "date": "2026-06-01",
      "line_items": [
        { "product_name": "Serverless Inference - Input Tokens", "cost": "0.246913" }
      ]
    }
  ]
}
```

- `data[].line_items[].cost` 求和作为「本月已用」，币种取 `currency`（缺省按 USD）；响应带 `next_cursor` 时跟随 `after` 参数分页并跨页累加，游标重复或超过 100 页按临时失败处理。
- `month` 缺省为当月；插件显式传当前 UTC 自然月。`organization_id` 目前可选、GA 后必填，插件经 `whoami` 发现后随请求携带。
- 该接口为 beta，按组织开通；未开通的账号返回 404，按临时失败处理。

## xAI（预付余额）

xAI 的推理 API Key 不能查询账单；余额与账单在独立的 Management API（`https://management-api.x.ai`）上，需要控制台创建的 **Management Key**（只读、Team 作用域）。获取方式：console.x.ai → Settings → Management Keys。凭证引用默认 `XAI_MANAGEMENT_KEY`，兼容 `XAI_MANAGEMENT_API_KEY`。

插件按以下步骤读取：

```http
GET https://management-api.x.ai/auth/management-keys/validation
Authorization: Bearer <Management Key>
```

返回（字段有裁剪）：

```json
{ "teamId": "65c1e471-...", "scope": "SCOPE_TEAM", "scopeId": "65c1e471-..." }
```

`scope` 为 `SCOPE_TEAM` 时用 `scopeId` 作为 team id（兼容旧字段 `teamId`）；无法确定单一 team 的 Key 按临时失败处理，不做多团队汇总。随后并行请求：

```http
GET https://management-api.x.ai/v1/billing/teams/<team_id>/prepaid/balance
GET https://management-api.x.ai/v1/billing/teams/<team_id>/postpaid/invoice/preview
Authorization: Bearer <Management Key>
```

返回（字段有裁剪）：

```json
{ "changes": [], "total": { "val": "-4500" } }
```

```json
{ "coreInvoice": { "totalWithCorr": { "val": "1234" } }, "billingCycle": { "year": 2026, "month": 10 } }
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `total.val` | 预付余额会计总额，单位 USD 美分，**负数代表可用余额**；插件取 `-val / 100` 作为「剩余额度」，下限 0 |
| `coreInvoice.totalWithCorr.val` | 当前账期已消费金额（USD 美分），显示为「本期已用」 |
| `billingCycle` | 月度账期，每月 1 日重置 |

注意：

- Management Key 与推理 Key 是两份互不替代的凭证：推理 Key 配在 `llm-pi-ai` 路由上，Management Key 写入凭据库（推荐在插件配置页的「供应商额外凭证」中填写）。
- `invoice/preview` 失败不影响余额显示，只是少一行「本期已用」。

## 阿里云百炼 Qwen Token Plan

DSH 的 `qwen-token-plan`、`qwen-token-plan-cn`、`qwen-token-plan-individual`、`qwen-token-plan-individual-cn` 使用 Token Plan 专属推理 Key（`sk-sp-*`）。该 Key 只能调用模型，不能查询套餐额度；额度必须通过控制台网关读取，请求需要**控制台访问令牌**。插件用**阿里云 AccessKey（AK/SK）**通过 ModelStudio OpenAPI `GenerateCLIAccessToken` 自动签发该令牌，因此配置的是长期有效的 AccessKey，而不是推理 Key。

配置步骤：

**1. 创建 RAM 用户与 AccessKey**

在 [RAM 控制台](https://ram.console.aliyun.com/users)的**权限管理 → 用户**页面创建新 RAM 用户，并为其创建一对 AccessKey（ID 以 `LTAI` 开头）。插件用它签发控制台访问令牌，不使用推理 Key。

**2. 创建并授予 `modelstudio-GenerateCLIAccessToken` 策略**

该 action 不在系统只读策略的授权范围内，需为该 RAM 用户新建自定义策略：

1. 在**权限管理 → 权限策略**页面新建权限策略，名称填 `modelstudio-GenerateCLIAccessToken`，在脚本编辑中输入：

```json
{
  "Version": "1",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "modelstudio:GenerateCLIAccessToken",
      "Resource": "*"
    }
  ]
}
```

2. 在**权限管理 → 授权**页面为该 RAM 用户新增 `modelstudio-GenerateCLIAccessToken` 授权。

**3. 在百炼控制台授予使用权限**

用主账号登录[百炼控制台·账号管理](https://bailian.console.aliyun.com/?tab=globalset#/user_management/user_management)：

1. 点击**添加用户**，选中刚才创建的 RAM 用户。
2. 点击该用户的**权限管理**，勾选**模型用量&免费额度-操作**和**智能体-操作**两项并保存。

**4. 在插件中保存 AccessKey**

推荐直接在插件配置页的「阿里云 AccessKey ID / Secret」中保存；也可以写入 DSH 凭据库的 `ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`。使用临时 STS 凭证时，安全令牌从 `ALIBABA_CLOUD_SECURITY_TOKEN` 读取。

```yaml
refs:
  QWEN_TOKEN_PLAN_CN_API_KEY: sk-sp-...
  ALIBABA_CLOUD_ACCESS_KEY_ID: LTAI...
  ALIBABA_CLOUD_ACCESS_KEY_SECRET: "..."
```

> AccessKey 可签发控制台访问令牌，请只在可信机器上保存。

签发与读取流程：

1. `POST https://modelstudio.<region>.aliyuncs.com/modelstudio/cli/generateAccessToken`（action `GenerateCLIAccessToken`，version `2026-02-10`，`ACS3-HMAC-SHA256` 签名）返回 `cliAccessToken`，即控制台访问令牌。签发主机按 region 选择：`cn-beijing` 用 `modelstudio.cn-beijing.aliyuncs.com`，`ap-southeast-1` 用 `modelstudio.ap-southeast-1.aliyuncs.com`。
2. 令牌为短期会话凭证，每次读取额度前现签现用。

插件按推理主机选择控制台网关：

| 推理主机 | 控制台网关 | region |
| --- | --- | --- |
| `token-plan.maas.qianwenaiapi.com` | `bailian-cs.console.aliyun.com` | `cn-beijing` |
| `token-plan.cn-beijing.maas.aliyuncs.com` | `bailian-cs.console.aliyun.com` | `cn-beijing` |
| `token-plan.maas.qwencloudapi.com` | `bailian-singapore-cs.alibabacloud.com` | `ap-southeast-1` |
| `token-plan.ap-southeast-1.maas.aliyuncs.com` | `bailian-singapore-cs.alibabacloud.com` | `ap-southeast-1` |

请求（与官方 CLI 相同的控制台接口）：

```http
POST https://bailian-cs.console.aliyun.com/cli/api.json?action=BroadScopeAspnGateway&product=sfm_bailian&api=...
Authorization: Bearer <签发的控制台访问令牌>
Content-Type: application/x-www-form-urlencoded
```

返回（字段有裁剪）：

```json
{
  "data": {
    "DataV2": {
      "data": {
        "data": {
          "per1MonthPercentage": 0.5,
          "per1MonthResetTime": 1786000000000
        }
      }
    }
  }
}
```

- `per1MonthPercentage` 是 0–1 的**已用**比例，剩余 = `100 - 已用`。
- `per1MonthResetTime` 是毫秒时间戳；为 0 或缺省时不显示重置时间。
- 状态行显示「套餐剩 X%」，展开面板显示月度额度与重置时间。
- AccessKey ID 或 Secret 任一缺失时返回 `missing-access-key`，客户端显示「未配置阿里云 AccessKey」。
- 国内账号使用新加坡套餐时，可在 `config.providers` 显式覆盖 `endpoint` 指向 `https://modelstudio-cs.console.aliyun.com/cli/api.json?action=IntlBroadScopeAspnGateway&product=sfm_bailian&api=...`，并设置 `keyNames: [ALIBABA_CLOUD_ACCESS_KEY_ID]`。

## Xiaomi MiMo 开放平台（按量余额 / Token Plan）

MiMo 的按量计费与 Token Plan 是两套独立产品，对应不同的 DSH provider：`xiaomi`（推理主机 `api.xiaomimimo.com`）和 `xiaomi-token-plan-*`（推理主机 `token-plan-*.xiaomimimo.com`）。Token Plan 额度由官方 Token Plan API 提供，直接用该 provider 的 Key（`tp-*` / `ttp-*`）查询；按量余额走账务查询 OpenAPI（`api.xiaomimimo.com/v1/platform/balance`），直接用推理 Key（`sk-*`）查询。

插件按 provider 类型选择数据源：按量计费只读取余额，Token Plan 只读取套餐额度，不会把两套数据混在一起显示。

### 配置步骤

按量余额的推理 Key（`sk-*`）同时用于调用模型与读取余额；Token Plan 的额度用推理 Key（`tp-*` / `ttp-*`）查询。两者都不需要额外凭证。

**1. 模型路由**

编辑 `$DSH_HOME/profiles/web/cordis.patch.yml`：

```yaml
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      xiaomi:
        apiKeyEnv: XIAOMI_API_KEY
        # baseURL 默认 https://api.xiaomimimo.com/v1，可省略
      xiaomi-token-plan-cn:
        apiKeyEnv: XIAOMI_TOKEN_PLAN_CN_API_KEY
```

只用按量接口时只保留 `xiaomi`；Token Plan 路由按需添加，Key 使用 `tp-*` / `ttp-*`。插件根据推理主机自动区分：`api.xiaomimimo.com` 只显示余额，`token-plan-*.xiaomimimo.com` 只显示套餐额度。

**2. 不需要给 llm-quota 增加配置**

只要推理 `baseURL` 的主机属于 `*.xiaomimimo.com`，插件会自动识别并推断计费类型：`api.xiaomimimo.com` 用推理 Key 读余额，`token-plan-*.xiaomimimo.com` 用该 provider 的 Key 调用同主机的 Token Plan API。只有走代理、换凭据名或自定义 provider 名时才需要显式覆盖。

推荐在 **Plugins → Installed plugins → 模型额度 → 插件配置 → 自定义供应商覆盖（JSON）** 中编辑，保存后立即生效。UI 中填写 `providers` 映射本身，不需要再包一层 `providers` 键，例如：

```json
{
  "xiaomi": {
    "kind": "xiaomi-mimo",
    "mode": "balance",
    "apiKeyNames": ["MY_MIMO_API_KEY"]
  },
  "my-token-plan": {
    "kind": "xiaomi-mimo",
    "mode": "plan",
    "apiKeyNames": ["MY_TOKEN_PLAN_KEY"]
  }
}
```

手工 YAML 配置仍可使用：

```yaml
- id: llm-quota
  name: '@cs-qyzhang/dsh-llm-quota'
  config:
    providers:
      xiaomi:
        kind: xiaomi-mimo
        mode: balance
        apiKeyNames: [MY_MIMO_API_KEY]
      my-token-plan:
        kind: xiaomi-mimo
        mode: plan
        apiKeyNames: [MY_TOKEN_PLAN_KEY]
        apiBase: https://token-plan-cn.xiaomimimo.com/v1
```

显式覆盖会整体替换自动解析结果，因此用到的字段都要写。字段含义：

- `mode`：`balance`（只查余额）或 `plan`（只查 Token Plan）；不写时按 provider id 推断，识别不出时同时读取余额与套餐。
- `apiKeyNames`：balance 模式指推理 Key（`sk-*`）的凭据引用（默认 `XIAOMI_API_KEY` / `MIMO_API_KEY`）；plan 模式指 Token Plan Key（`tp-*` / `ttp-*`）的凭据引用。
- `apiBase`：Token Plan 专属 Base URL（默认 `https://token-plan-cn.xiaomimimo.com/v1`）。

**3. 生效与验证**

UI 保存后立即生效；手工修改 YAML 后重启 dsh 或刷新页面。在已有会话中查看输入框下方的状态行；凭证未配置时会显示「未配置 API Key」。

按量计费（`mode: balance`，账务查询 OpenAPI，推理 Key）：

```http
GET https://api.xiaomimimo.com/v1/platform/balance
Authorization: Bearer sk-<...>
```

Token Plan（`mode: plan`，Token Plan Key；Base URL 与推理 `baseURL` 相同）：

```http
GET https://token-plan-cn.xiaomimimo.com/v1/platform/token_plan
Authorization: Bearer tp-<...>
```

未指定 `mode` 的显式自定义覆盖用同一份 `apiKeyNames` 凭据同时读取余额与套餐。

余额返回（字段有裁剪）：

```json
{
  "balance_infos": [
    {
      "currency": "CNY",
      "total_available": "65.27",
      "cash_balance": "60.00",
      "gift_balance": "5.27",
      "frozen_balance": "0"
    }
  ]
}
```

Token Plan 返回（字段有裁剪）：

```json
{
  "object": "token_plan",
  "plan_code": "pro",
  "period": {
    "start_at": "2026-09-21 23:59:59",
    "end_at": "2027-09-21 23:59:59"
  },
  "quota": {
    "total_credits": 10000000,
    "used_credits": 1500000,
    "remaining_credits": 8500000
  },
  "auto_renew": false,
  "claw_enabled": false
}
```

- 按量计费只返回 `amount`、`cashBalance`、`giftBalance`、`frozenBalance` 与 `currency`，不含 `plan`。
- Token Plan 只返回 `plan`，不含余额字段。
- 响应中的 `mode`（`balance` / `plan`）供客户端区分标题与图标；未指定模式的自定义覆盖不返回该字段。
- `amount` 取 `total_available`，缺失时回退 `cash_balance`；`cash_balance` / `gift_balance` 是拆分项。
- 币种取 `balance_infos[].currency`，缺省 `CNY`。
- `quota.total_credits` 是周期总额度（含补偿积分），`used_credits` 是已用积分；`plan.used` / `plan.limit` 取这两个值，`plan.name` 取 `plan_code`。
- 已用百分比按 `used_credits / total_credits` 计算，`used_credits` 缺失时按 `(total_credits - remaining_credits) / total_credits` 计算。
- `period.end_at` 是 UTC 时间（`YYYY-MM-DD HH:mm:ss`），作为套餐额度的重置时间 `plan.resetAt`。
- 对应模式的接口可用即返回成功；按量模式无余额、Token Plan 模式无套餐额度时按临时失败处理。凭证缺失返回 `missing-credential` 终态，客户端显示「未配置 API Key」。
- 自动解析覆盖 `xiaomi`、`xiaomi-token-plan-cn`、`xiaomi-token-plan-sgp`、`xiaomi-token-plan-ams` 等已知主机，并按主机推断 `mode`；自定义代理可在 `config.providers` 中用 `kind: xiaomi-mimo` 显式指定 `mode`、`apiKeyNames` 与 `apiBase`。

## Radius（余额 + 本期已用）

Radius 是 Pi / Earendil AI 网关（`radius.pi.dev`）。API Key 是组织级网关 bearer 凭证，一个 Key 只绑定一个组织，所以插件先通过组织列表发现组织 id，再读取账单汇总，一次拿到余额与本期（UTC 当月）已产生费用。凭证引用默认 `RADIUS_API_KEY`：

```http
GET https://radius.pi.dev/v1/organizations
Authorization: Bearer <RADIUS_API_KEY>
```

从 `organizations` 中取 `selected: true` 的条目（没有则取第一条）的 `id`，随后：

```http
GET https://radius.pi.dev/v1/organizations/<org_id>/billing
Authorization: Bearer <RADIUS_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "ok": true,
  "currency": "USD",
  "balance": { "available": 45, "credit_balance": 40, "reserved": 5 },
  "current_period": { "actual_charged": 12.34 },
  "all_time": { "actual_charged": 123.45 }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `balance.available` | 剩余额度，状态行主金额 |
| `current_period.actual_charged` | 本期已用，面板显示「本期已用」 |
| `balance.credit_balance` / `balance.reserved` | 信用余额 / 预留金额，附加信息 |
| `all_time.actual_charged` | 历史累计已用，附加信息 |
| `currency` | 币种，缺省按 USD |

注意：

- 状态行显示「余额 $X」，金额按响应币种格式化为两位小数；完整原始数值仍保留在响应中。
- `ok` 非 `true`、组织列表为空或缺 `id`、`balance.available` / `current_period.actual_charged` 缺失都按临时失败处理。
- `missing-credential` 是终态，客户端显示「未配置 API Key」。

## Hugging Face（本月已用）

Hugging Face 没有余额接口，插件读取 Hub 的账单用量接口（`usage-v2`），按当前 UTC 自然月汇总已产生费用。凭证引用默认 `HF_TOKEN`，兼容 `HUGGINGFACE_TOKEN`：

```http
GET https://huggingface.co/api/settings/billing/usage-v2?startDate=<UTC 月初 Unix 秒>&endDate=<当前日期次日 00:00 UTC 的 Unix 秒>
Authorization: Bearer <HF_TOKEN>
```

`startDate` / `endDate` 是必填的整数 Unix 时间戳（秒）。响应 schema 未写进 Hub OpenAPI，适配器兼容兄弟账单接口的几种行结构：`usage` / `sessions` 行（`{usage: rows | {分组: rows}, period}`）、`periods` 分组（`{periods: [{period, usage|sessions: rows}]}`）或它们的数组。用量行与顶层字段：

| 字段 | 含义 |
| --- | --- |
| `costCents` | 费用（美分），除以 100 计入「本月已用」 |
| `totalCostMicroUSD`（兼容 `totalCostMicroUsd`） | 费用（微美元），除以 10^6 计入「本月已用」 |
| `requestCount` / `inputTokens` / `outputTokens` / `cachedInputTokens` | 请求数与 token 数，逐行累加 |
| `creditsRemaining` / `remainingCredits` / `creditsRemainingCents` | 剩余 Credits（顶层可选字段，附加信息） |

注意：

- 状态行显示「本月已用 $X」；行内只有计数没有金额时返回 `usageOnly: true`，其中存在有限数值 `requestCount` 时状态行降级为「本月已用 N 次」，不虚构金额。仅有 token 计数不会自动显示为请求次数。
- 金额字段只出现一个就按其口径换算，多个同时出现会叠加求和。
- 行结构或字段完全无法识别时按临时失败处理。

## OpenCode Go（5h / 周 / 月订阅额度）

OpenCode Go 是 opencode.ai 上的订阅产品，额度端点固定为 `GET https://opencode.ai/inference/go/v1/usage`。`opencode.ai` 同时承载其他产品，按主机无法区分，插件按 URL 路径识别：`baseURL` 为 `opencode.ai` 且路径以 `/inference/go` 开头才是 Go，纯 `/inference` 不解析。凭证引用默认 `OPENCODE_GO_API_KEY`，兼容 `OPENCODE_API_KEY`：

```http
GET https://opencode.ai/inference/go/v1/usage
Authorization: Bearer <OPENCODE_GO_API_KEY>
```

返回（字段有裁剪）：

```json
{
  "usage": {
    "rolling": { "status": "ok", "percent": 20, "resetsAt": "2026-10-24T15:30:00Z" },
    "weekly": { "status": "ok", "percent": 50, "resetsAt": "2026-10-30T02:30:00Z" },
    "monthly": { "status": "ok", "percent": 80, "resetsAt": "2026-11-01T00:00:00Z" }
  }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `usage.rolling` | 5 小时滚动窗口（月上限的 20%） |
| `usage.weekly` | 周窗口（月上限的 50%） |
| `usage.monthly` | 月窗口（月上限的 100%） |
| `percent` | **已用**百分比（0–100），剩余 = `100 - percent` |
| `status` | `ok` / `rate-limited`；任一窗口 `rate-limited` 时结果带 `status: "rate-limited"` |
| `resetsAt` | 窗口重置时间，ISO 8601 |

注意：

- 状态行显示「5 小时剩 X% · 周剩 Y%」，月窗口在展开面板显示为「月额度」。
- `percent` 的语义是**已用**不是剩余，与社区同源工具（opencode-plan-usage 等）的进度条一致：新窗口是 0%，`rate-limited` 时到 100%。
- `rolling` 与 `weekly` 缺失按临时失败处理；`monthly` 可选，缺失时面板少一行。

## GitHub Copilot（Premium 请求 / AI Credits 额度）

GitHub Copilot 是订阅制额度，不走推理 Key 余额。插件读取 VS Code Copilot 扩展正在使用的内部接口 `GET https://api.github.com/copilot_internal/user`，推理主机 `api.individual.githubcopilot.com` / `api.business.githubcopilot.com` / `api.enterprise.githubcopilot.com`（任意 `*.githubcopilot.com`）都映射到该端点。凭证是 GitHub Token（`gho_` / `ghu_` / `ghp_` 或 PAT），引用默认 `COPILOT_GITHUB_TOKEN`，兼容 `GITHUB_TOKEN` / `GH_TOKEN` / `GITHUB_COPILOT_TOKEN`：

```http
GET https://api.github.com/copilot_internal/user
Authorization: Bearer <GitHub Token>
```

返回（字段有裁剪）：

```json
{
  "copilot_plan": "pro",
  "token_based_billing": true,
  "quota_reset_date_utc": "2026-11-01T00:00:00Z",
  "quota_snapshots": {
    "premium_interactions": { "percent_remaining": 80, "entitlement": 300, "quota_remaining": 240 },
    "chat": { "percent_remaining": 65 }
  }
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `quota_snapshots.premium_interactions` | Premium 请求 / AI Credits 额度，状态行「套餐剩 X%」 |
| `percent_remaining` | 剩余百分比（优先使用）；缺失时用 `quota_remaining / entitlement` 推算 |
| `unlimited` / `overage_permitted` | 任一为 `true` 时按不限量处理 |
| `copilot_plan` | 套餐名（`pro` / `business` 等），面板标题显示 `GitHub Copilot · <plan>` |
| `quota_snapshots.chat` | Chat 额度，面板显示「Chat 额度」 |
| `token_based_billing` | AI Credits 计费标记（顶层或快照级）；存在时额度行标签为「AI 额度」，否则为「Premium 请求」 |
| `quota_reset_date_utc` / `quota_reset_date` | 额度重置时间，`quota_reset_date_utc` 优先 |

注意：

- 这是**非官方内部接口**，字段或可用性可能随时变化；403 / 404 等按临时失败处理，不做回退。
- 官方 REST `GET /users/{username}/settings/billing/ai_credit/usage`（fine-grained PAT，`Plan: read` 权限）只报消耗量，不含套餐额度与剩余，无法换算百分比，插件只读内部接口。
- 凭证缺失返回 `missing-credential`，客户端显示「未配置 GitHub Token」。

## Anthropic（本月已用）

Anthropic 没有余额接口，插件读取 Admin API 的用量分析接口，显示当前 UTC 自然月已产生费用。需要组织 **Admin API Key**（`sk-ant-admin…`，Claude Console → Settings → Admin Keys 创建），Messages 用的推理 Key 不能查询；凭证引用默认 `ANTHROPIC_ADMIN_KEY`，兼容 `ANTHROPIC_ADMIN_API_KEY`。Analytics 接口另需 Admin Key 具备 `read:analytics` scope：

```http
GET https://api.anthropic.com/v1/organizations/analytics/cost?starting_at=<UTC 月初>&ending_at=<当前日期次日 00:00 UTC>&group_by[]=cost_type
x-api-key: <Admin Key>
anthropic-version: 2023-06-01
anthropic-beta: analytics-usage-cost-2026-08-24
```

返回（字段有裁剪）：

```json
{
  "data": [
    { "group": { "cost_type": "tokens" }, "cost": { "amount": "1234.56" } },
    { "group": { "cost_type": "web_search" }, "cost": { "amount": "100.00" } }
  ],
  "next_page": null
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `cost.amount` | 该行费用，**USD 美分**（`"1234.56"` = $12.35），全部行求和后除以 100 得「本月已用」 |
| `group.cost_type` | 费用类型（`tokens` / `web_search` 等），按类型汇总为附加信息（`costTypeBreakdown`） |
| `next_page` | 分页游标，插件以 `page` 参数跟随，最多 100 页 |

插件会附带 `GET /v1/organizations/analytics/usage`（同上请求头）补充 token 统计，失败只丢弃附加信息，不影响本月已用。其 `usage` 行的 `uncached_input_tokens`、`cache_read_input_tokens`、`cache_creation.ephemeral_5m_input_tokens`、`cache_creation.ephemeral_1h_input_tokens` 计入输入，`output_tokens` 计入输出。

注意：

- 状态行显示「本月已用 $X」，不是余额；Analytics 报表通常 4 小时内刷新，分页最多 100 页，游标异常或达到上限按临时失败处理。
- 凭证缺失返回 `missing-credential`，客户端显示「未配置 Admin Key」。

## OpenAI（本月已用）

OpenAI 同样没有余额接口，插件读取 Organization Costs API，显示当前 UTC 自然月已产生费用。需要 **Admin API Key**（`sk-admin…`，platform.openai.com → Admin keys 创建，仅组织 Owner 可建），Responses / Chat 用的推理 Key 不能查询；凭证引用默认 `OPENAI_ADMIN_KEY`，兼容 `OPENAI_ADMIN_API_KEY`：

```http
GET https://api.openai.com/v1/organization/costs?start_time=<UTC 月初 Unix 秒>&end_time=<当前日期次日 00:00 UTC 的 Unix 秒>&bucket_width=1d
Authorization: Bearer <Admin Key>
```

返回（字段有裁剪）：

```json
{
  "object": "page",
  "results": [
    { "amount": { "value": 12.34, "currency": "usd" } }
  ],
  "has_more": false,
  "next_page": null
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `results[].amount.value` | 该行费用（USD 小数），全部行求和作为「本月已用」 |
| `has_more` / `next_page` | 分页游标；插件跟随 `next_page` 继续请求，最多 100 页；游标缺失、重复或达到上限时按临时失败处理 |

插件会附带请求用量接口补充统计（失败只丢弃附加信息）：

```http
GET https://api.openai.com/v1/organization/usage/completions?start_time=<UTC 月初 Unix 秒>&end_time=<当前日期次日 00:00 UTC 的 Unix 秒>&bucket_width=1d
```

其 `results` 行的 `input_tokens` / `output_tokens` / `num_model_requests` 累加为输入 / 输出 Tokens 与请求数。

注意：

- 状态行显示「本月已用 $X」；成本数据比实时用量略有滞后。
- 凭证缺失返回 `missing-credential`，客户端显示「未配置 Admin Key」。

## Cloudflare Workers AI / AI Gateway（余额 + 本期已用）

Cloudflare 的计费在账户侧，插件读取 AI Gateway 的计费接口，需要**账户级 API Token**（带 AI Gateway Read 与 Billing Read 权限）加 `CLOUDFLARE_ACCOUNT_ID`——与推理用的 Workers AI / AI Gateway Token 是两份互不替代的凭证，推理 Token 读不到账单。凭证引用默认 `CLOUDFLARE_API_TOKEN`，兼容 `CLOUDFLARE_API_KEY`；账户 ID 固定读 `CLOUDFLARE_ACCOUNT_ID`。主机 `api.cloudflare.com` / `gateway.ai.cloudflare.com` / `*.workers.dev` 都映射到 `https://api.cloudflare.com/client/v4`：

```http
GET https://api.cloudflare.com/client/v4/accounts/<account_id>/ai-gateway/billing/credit-balance
Authorization: Bearer <账户级 API Token>
```

```http
GET https://api.cloudflare.com/client/v4/accounts/<account_id>/ai-gateway/billing/usage-history?value_grouping_window=day&start_time=<UTC 月初毫秒>&end_time=<当前日期次日 00:00 UTC 的毫秒>
Authorization: Bearer <账户级 API Token>
```

返回（字段有裁剪）：

```json
{ "success": true, "errors": [], "result": { "balance": 95.5, "has_default_payment_method": true } }
```

```json
{ "success": true, "errors": [], "result": { "history": [ { "aggregated_value": 3.21 } ] } }
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `result.balance` | 剩余预付 Credit（USD），状态行「余额 $X」 |
| `result.has_default_payment_method` | 是否绑定默认支付方式 |
| `result.history[].aggregated_value` | 日用量金额，按天求和得「本期已用」 |

注意：

- 两个接口**单侧失败可容忍**：只剩余额或只剩本月已用也照常显示（状态行优先显示余额，退回「本月已用」）；两侧都失败才按临时失败处理。
- 响应必须是标准 `{ success, errors, result }` 信封，`success: false` 或缺 `result` 按临时失败处理。
- 任一凭证缺失返回 `missing-credential`，客户端显示「未配置 Cloudflare API Token 或 Account ID」。

## OpenAI Codex（5h / 周 / 月订阅额度）

OpenAI Codex（legacy）读取的是 ChatGPT 订阅的 5 小时 / 周 / 月窗口额度（月窗口可选），不是 API Key 账单。插件请求 ChatGPT 后端用量接口 `GET https://chatgpt.com/backend-api/wham/usage`；`chatgpt.com` 不能按主机自动映射，插件按 URL 路径识别（`chatgpt.com` 且路径含 `/backend-api`），也可在 `config.providers` 显式声明。凭证是 ChatGPT OAuth access token（如 Codex CLI 登录后的凭证），引用默认 `OPENAI_CODEX_TOKEN`，兼容 `OPENAI_CODEX_OAUTH_TOKEN` / `CHATGPT_OAUTH_TOKEN`；另需账户 ID（`ChatGPT-Account-Id` 头），引用 `OPENAI_CODEX_ACCOUNT_ID`，兼容 `CHATGPT_ACCOUNT_ID`，**两件缺一不可**：

```http
GET https://chatgpt.com/backend-api/wham/usage
Authorization: Bearer <ChatGPT OAuth access token>
ChatGPT-Account-Id: <account_id>
```

返回（字段有裁剪）：

```json
{
  "plan_type": "plus",
  "rate_limit": {
    "primary_window": { "used_percent": 20, "reset_at": 1793019108 },
    "secondary_window": { "used_percent": 40, "reset_after_seconds": 3600 },
    "monthly_window": { "used_percent": 12, "reset_at": 1796083200 }
  },
  "rate_limit_reset_credits": { "available_count": 2 },
  "additional_rate_limits": [ { "label": "o3", "used_percent": 10 } ]
}
```

字段含义：

| 字段 | 含义 |
| --- | --- |
| `rate_limit.primary_window` | 5 小时窗口 |
| `rate_limit.secondary_window` | 周窗口 |
| `rate_limit.monthly_window` | 月窗口（可选），字段与前两个窗口相同；缺失时面板少一行 |
| `used_percent` | **已用**百分比，剩余 = `100 - used_percent` |
| `reset_at` / `reset_after_seconds` | 重置时间：绝对时间戳优先，缺省用 `now + reset_after_seconds` 推算 |
| `plan_type` | 套餐类型（`plus` / `pro` / `team` 等），作为附加信息返回 |
| `rate_limit_reset_credits.available_count` | 可用重置券数量，附加信息 |
| `additional_rate_limits[]` | 附加窗口（如特定模型），附加信息 |

注意：

- 这是从 openai/codex 源码逆向出来的**非公开内部接口**，不是公开承诺，字段与可用性可能随时变化，需要容错。
- 状态行显示「5 小时剩 X% · 周剩 Y%」；5 小时窗口缺失按临时失败处理，周窗口与月窗口可选，月窗口缺失时面板少一行。
- 凭证缺失返回 `missing-credential`，客户端显示「未配置 ChatGPT OAuth Token」。

## 自定义或增加 provider

### 显式覆盖

未知代理不会从推理 `baseURL` 自动猜测额度地址。在插件行的 `config.providers` 中显式声明完整适配器，不需要改代码：

```yaml
- id: llm-quota
  name: '@cs-qyzhang/dsh-llm-quota'
  config:
    providers:
      my-glm:
        kind: glm
        endpoint: https://api.z.ai/api/monitor/usage/quota/limit
        keyNames: [MY_GLM_API_KEY]
      my-kimi:
        kind: kimi
        endpoint: https://api.kimi.com/coding/v1/usages
        keyNames: [MY_KIMI_KEY]
```

`kind` 必须是已有适配器：`account`、`anthropic`、`baseten`、`cloudflare`、`deepseek`、`fireworks`、`github-copilot`、`glm`、`huggingface`、`kimi`、`minimax`、`moonshot`、`openai`、`openai-codex`、`opencode-go`、`openrouter`、`qwen`、`radius`、`together`、`vercel-gateway`、`xai`、`xiaomi-mimo`。

- 某个 provider 的显式配置会整体替代自动解析结果，因此自定义 GLM / Kimi / MiniMax / Moonshot / OpenRouter / Vercel AI Gateway 应同时提供 `endpoint` 和 `keyNames`。
- `xiaomi-mimo` 的 `apiKeyNames` 在 balance 模式填推理 Key 的凭据引用（默认 `XIAOMI_API_KEY` / `MIMO_API_KEY`）、在 plan 模式填 Token Plan Key 的凭据引用；`apiBase` 是 Token Plan 专属 Base URL（默认 `https://token-plan-cn.xiaomimimo.com/v1`）。`mode` 可选 `balance` 或 `plan`。
- `qwen` 的 `endpoint` 是控制台 `cli/api.json` 完整地址，`keyNames` 是 AccessKey ID 的引用名（默认 `ALIBABA_CLOUD_ACCESS_KEY_ID`）；AccessKey Secret 固定读 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`，可选 STS 安全令牌固定读 `ALIBABA_CLOUD_SECURITY_TOKEN`。
- `xai` 的 `endpoint` 是 Management API 基地址（默认 `https://management-api.x.ai`），`keyNames` 默认取 `XAI_MANAGEMENT_KEY` / `XAI_MANAGEMENT_API_KEY`。
- `fireworks` 的 `endpoint` 是 Gateway API 基地址（默认 `https://api.fireworks.ai/v1`），适配器在其后补全账号与账单路径。
- `anthropic` 的 `endpoint` 是 Analytics 成本接口完整地址（默认 `https://api.anthropic.com/v1/organizations/analytics/cost`），`keyNames` 填 Admin Key 的凭据引用；`openai` 同理（默认 `https://api.openai.com/v1/organization/costs`，`keyNames` 填 `sk-admin…` 的凭据引用）。
- `github-copilot` 的 `endpoint` 是 `https://api.github.com/copilot_internal/user`，`keyNames` 填 GitHub Token 的凭据引用。
- `radius` 的 `endpoint` 是网关基地址（默认 `https://radius.pi.dev`）；`huggingface` 的 `endpoint` 是 `usage-v2` 接口完整地址；`opencode-go` 的 `endpoint` 是 `https://opencode.ai/inference/go/v1/usage`，三者 `keyNames` 均可填推理 Key 的凭据引用。
- `openai-codex` 除 `keyNames`（ChatGPT OAuth Token 的凭据引用）外还固定读取 `OPENAI_CODEX_ACCOUNT_ID` / `CHATGPT_ACCOUNT_ID` 作为账户 ID，两者缺一不可。
- `cloudflare` 的 `endpoint` 是 API 基地址（默认 `https://api.cloudflare.com/client/v4`），`keyNames` 填账户级 API Token 的凭据引用；账户 ID 同样固定读取 `CLOUDFLARE_ACCOUNT_ID`。
- 显式覆盖不要求 DSH 中存在同名激活路由。

### 接入新的额度体系

每个 Provider 在单个模块中声明路由、读取和展示；`client.js` 不含供应商分支。内置模块从 `providers/index.js` 的 `builtinProviders()` 注册，独立模块通过 `providerModules` 加载。独立模块可直接使用公开子路径导入：

#### 完整独立 ESM 示例

```js
// acme-provider.mjs
import { defineProvider } from '@cs-qyzhang/dsh-llm-quota/provider'

export default defineProvider({
  kind: 'acme',
  view: {
    preset: 'balance',
    title: { key: 'acmeTitle' },
    errors: { 'missing-credential': { key: 'acmeMissingKey' } },
    credentials: [{
      id: 'acme-key',
      refs: ['ACME_API_KEY'],
      label: 'Acme API key',
      hint: 'Used to read the Acme balance.',
      placeholder: 'ACME_API_KEY',
    }],
    history: [{
      key: 'amount', path: 'amount', unit: 'currency',
      label: { key: 'metricAmount' },
    }],
    messages: {
      en: { acmeTitle: 'Acme', acmeMissingKey: 'Configure an Acme API key.' },
      zh: { acmeTitle: 'Acme', acmeMissingKey: '请配置 Acme API Key。' },
    },
  },

  // 可选；不写 route() 时也可声明 hosts 做静态 HTTPS 主机映射。
  route({ inference }) {
    let url
    try {
      url = new URL(inference.baseURL)
    } catch {
      return undefined
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.hostname !== 'api.acme.example') {
      return undefined
    }
    return {
      endpoint: 'https://api.acme.example/v1/quota',
      keyNames: inference.keyNames.length ? inference.keyNames : ['ACME_API_KEY'],
    }
  },

  async read({ route, credentials, http }) {
    const key = await credentials.resolve(route.keyNames)
    if (!key) return { reason: 'missing-credential' }
    const data = await http.json(route.endpoint, {
      headers: { Authorization: `Bearer ${key}` },
    })
    return { currency: 'USD', amount: String(data.balance) }
  },
})
```

在「插件配置 → 自定义供应商模块（JSON）」中保存模块说明符，例如：

```json
["./providers/acme-provider.mjs"]
```

上例的相对路径按 **Host 进程工作目录**解析，不是按插件配置文件的目录解析。也可使用 npm 包说明符或绝对路径。保存会重启 Host 并重新注册模块；刷新已打开的页面以获取新的展示、文案、凭证和历史 manifest。

#### Provider 字段与运行时上下文

`defineProvider()` 实际强制校验：输入必须是对象、`kind` 必须是非空字符串、`read()` 必须是函数，`services` 若提供必须是字符串数组。它不会完整验证 `view`、`hosts` 或 `present()` 的返回值，模块作者必须遵守下述约定。

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `kind` | 是 | 注册身份，同时作为响应 `viewId`；重复注册会报错 |
| `read(context)` | 是 | 读取额度并返回非数组对象；异常由 Host 按临时失败处理 |
| `hosts` | 否 | `{ 推理 hostname: 额度 endpoint }`，主机重复会报错；通用映射只接受无用户名密码的 HTTPS baseURL |
| `route(context)` | 否 | 可异步，按实时配置返回 route；在普通 `hosts` 映射前按 registry 顺序执行 |
| `matchProvider(provider)` | 否 | 按 provider id 直接匹配，发生在 DSH 激活目录查询前 |
| `normalizeOverride({ override, provider })` | 否 | 规范化显式 `config.providers` 项，例如补默认凭证名或 mode |
| `services` | 否 | `read()` 所需的 Host 服务名数组；不会把完整 Cordis ctx 传给普通 Provider |
| `allowSpecialBeforeOAuth` | 否 | 默认等于是否定义了 `route()`；控制 OAuth-only 路由能否先尝试专用适配器 |
| `view` | 否 | 静态展示、错误、凭证、历史和文案声明 |
| `present(data, helpers)` | 否 | Host 上生成纯数据 ViewModel，覆盖动态标题、行、compact、badge、gauge 或错误 |

`route()` 收到 `{ provider, directory, profile, inference, services }`。`inference` 只包含 `baseURL`、`keyNames`、`oauth`；当前通用解析器向 route context 提供 `launchEnvironment` 服务。返回 route 可省略 `kind/provider`，由当前 Provider 和查询补齐；`endpoint`、`keyNames` 的含义由 Provider 自己的 `read()` 决定。

`read()` 收到：

- `route`：已生成 `cacheKey` 的完整路由；缓存指纹只包含 `provider/kind/endpoint/mode/keyNames`，自定义扩展字段若影响额度身份，应由 Provider 纳入这些字段。
- `credentials.resolve(names)`：按候选引用顺序解析非空秘密字符串。
- `http.json(url, init)`：共享 JSON 请求，自动传入超时/取消信号；非 2xx 或 JSON 解析失败会抛错。
- `services`：仅顶层声明的服务；`signal`：当前 `AbortSignal`；`nowIso`：ISO 时间函数。

返回数据的 `reason !== undefined` 或显式 `ok: false` 都表示失败，失败不会缓存或写历史。包装层强制覆盖 `provider` 和 `updatedAt`，数据 `kind` 可覆盖注册 `kind`（例如 `balance`），并附加 `viewId: <注册 kind>` 和 `view`。凭证值不会出现在 manifest 或公开失败 route 中。

#### 展示、文案与历史

`view.preset` 可选 `balance | credits | usage | plan`。静态 `view` 与 preset 浅合并，可声明 `title`、`compact`、`badge`、`rows`、`gauge`、`errors`、`credentials`、`history`、`messages`。`present()` 的 helpers 提供 `message`、`formatAmount`、`formatNumber`、`formatWindow`、`resetLabel`、`row`；输出必须是可序列化纯数据，文案使用 `{ key, params }`，不能依赖在浏览器执行函数或 React 组件。

`credentials` 项包含稳定的 `id`、候选 `refs` 及配置页文案，manifest 按 `id` 首次出现去重。`messages` 按语言全局合并，并不会自动按 Provider 命名空间隔离，因此 key 应保持唯一；通用键可来自 `locale/*.json`，专属键可随 Provider 提供，缺失语言回退英文。

`history` 是实际采集声明，每项为 `{ key, path, unit, label }`，`unit` 当前为 `currency` 或 `percent`。preset 提供默认指标：balance 为 `amount/cycleUsage`，credits 为 `amount`，usage 为 `usedAmount`，plan 为 `fiveHour/weekly/monthly`。Provider 自己声明 `history` 会**替换** preset 数组；没有 preset 且未声明 history 的 Provider 不写历史点。manifest 的 `history` 与 `historyPriority` 同时驱动图表标签和默认曲线。

#### 模块加载与内置接入

动态导入依次选择模块的 `default ?? providers ?? provider` 导出，值可为单个 Provider 或 Provider 数组；未预先调用 `defineProvider()` 的普通对象会在注册时包装。重复 `kind`、重复 `hosts` hostname、无效模块或无效 Provider 会使 registry 进入 `readyError`，`/api/llm-quota/views` 返回 `ok: false, reason: 'error'`；不会把它描述成静默跳过坏模块。

自定义模块是 Host 上运行的**受信任任意 ESM 代码**，不是安全沙箱。受限 `read()` 上下文只减少常规适配器对 Cordis 的依赖，并不限制模块本身的 Node.js 能力。浏览器只接收可序列化 manifest/ViewModel，不执行第三方前端代码。

若将新 Provider 收入本插件内置版本，则在 `providers/` 新建模块并在 `providers/index.js` 的 `builtinProviders()` 中按路由优先级登记；展示和历史都放在该模块，不向 `resolve.js` 或 `client.js` 添加品牌分支。公开入口 `@cs-qyzhang/dsh-llm-quota/provider` 还导出 `resolveKey`、`fetchJson`、金额/钱包/时间工具和 `providerFailure` 等共享辅助，来源见 `provider.js`。

## 接口稳定性

- DeepSeek 账号余额走 dsh 内部服务，稳定性由 dsh 版本决定。
- DeepSeek API Key 余额是官方公开接口。
- Z.AI / 智谱 与 Kimi 的额度接口不是公开文档 API，属于其前端或 CLI 正在使用的接口；字段或路径变化时，只需调整对应适配器。
- GLM / Kimi 只返回一个有效额度窗口是合法情况；完全无法识别的响应按临时失败处理，不会覆盖旧成功数据。
- Qwen 控制台接口不是公开 API，字段可能变化，且需要控制台凭证；MiMo 按量余额走公开的账务查询 OpenAPI（推理 Key）。
- Baseten / Fireworks AI / Together AI 只报告已用金额，没有余额或套餐百分比；Together 的用量接口是 beta、按组织开通。Hugging Face 的 `usage-v2` 响应 schema 未写进 Hub OpenAPI，适配器按兄弟接口的行结构兼容解析。
- xAI 账单走 Management API，需要控制台创建的 Management Key（与推理 Key 不同），金额字段是 USD 美分且预付余额以负数表示。
- Anthropic / OpenAI 的用量走 Admin API，需要 Admin Key（`sk-ant-admin…` / `sk-admin…`）；Anthropic 走 Analytics 接口（需 `read:analytics` scope），`amount` 为 USD 美分；OpenAI 的成本数据比实时用量略有滞后。
- GitHub Copilot 的 `copilot_internal/user` 与 OpenAI Codex 的 `chatgpt.com/backend-api/wham/usage` 都是非公开内部接口（后者从 openai/codex 源码逆向），字段或可用性可能随时变化，需按临时失败容错。
- Radius 的组织 / 账单接口与 Cloudflare 的 AI Gateway 计费接口需要各自的专用凭证（组织级 API Key、账户级 API Token + Account ID），与推理凭证分开管理。
- 支持的 dsh 范围只在 `package.json` 的 `engines` 中声明；Loader 优先读取 `fiber.effectiveConfig`，回退 `fiber.config`。升级 dsh 后需重新核对目录、配置结构和 manifest 行为。
