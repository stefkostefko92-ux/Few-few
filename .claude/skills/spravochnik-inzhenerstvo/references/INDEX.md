# Указател — spravochnik-inzhenerstvo

Описанията са от източника (английски). Чети само нужната справка.

## Качество, тестове, планиране и документация

### Агенти (ревю и оправяне) (18)

| Справка | Файл | За какво |
|---|---|---|
| agent-architect | [agent-architect.md](agent-architect.md) | Software architecture specialist for system design, scalability, and technical decision-making. Use PROACTIVELY when planning new features, refactoring large systems,… |
| agent-code-architect | [agent-code-architect.md](agent-code-architect.md) | Designs feature architectures by analyzing existing codebase patterns and conventions, then providing implementation blueprints with concrete files, interfaces, data… |
| agent-code-explorer | [agent-code-explorer.md](agent-code-explorer.md) | Deeply analyzes existing codebase features by tracing execution paths, mapping architecture layers, and documenting dependencies to inform new development. |
| agent-code-reviewer | [agent-code-reviewer.md](agent-code-reviewer.md) | Expert code review specialist. Proactively reviews code for quality, security, and maintainability. Use immediately after writing or modifying code. MUST BE USED for… |
| agent-code-simplifier | [agent-code-simplifier.md](agent-code-simplifier.md) | Simplifies and refines code for clarity, consistency, and maintainability while preserving behavior. Focus on recently modified code unless instructed otherwise. |
| agent-comment-analyzer | [agent-comment-analyzer.md](agent-comment-analyzer.md) | Analyze code comments for accuracy, completeness, maintainability, and comment rot risk. |
| agent-commit-reviewer | [agent-commit-reviewer.md](agent-commit-reviewer.md) | Reviews a staged diff and drafts a Conventional Commits-compliant message matching the repository's actual history norms. Use before committing, or when asked to write… |
| agent-doc-updater | [agent-doc-updater.md](agent-doc-updater.md) | Documentation and codemap specialist. Use PROACTIVELY for updating codemaps and documentation. Generates docs/CODEMAPS/*, updates READMEs and guides. Backs the… |
| agent-docs-lookup | [agent-docs-lookup.md](agent-docs-lookup.md) | When the user asks how to use a library, framework, or API or needs up-to-date code examples, use Context7 MCP to fetch current documentation and return answers with… |
| agent-e2e-runner | [agent-e2e-runner.md](agent-e2e-runner.md) | End-to-end testing specialist using Vercel Agent Browser (preferred) with Playwright fallback. Use PROACTIVELY for generating, maintaining, and running E2E tests.… |
| agent-performance-optimizer | [agent-performance-optimizer.md](agent-performance-optimizer.md) | Performance analysis and optimization specialist. Use PROACTIVELY for identifying bottlenecks, optimizing slow code, reducing bundle sizes, and improving runtime… |
| agent-planner | [agent-planner.md](agent-planner.md) | Expert planning specialist for complex features and refactoring. Use PROACTIVELY when users request feature implementation, architectural changes, or complex… |
| agent-pr-test-analyzer | [agent-pr-test-analyzer.md](agent-pr-test-analyzer.md) | Review pull request test coverage quality and completeness, with emphasis on behavioral coverage and real bug prevention. |
| agent-refactor-cleaner | [agent-refactor-cleaner.md](agent-refactor-cleaner.md) | Dead code cleanup and consolidation specialist. Use PROACTIVELY for removing unused code, duplicates, and refactoring. Runs analysis tools (knip, depcheck, ts-prune) to… |
| agent-silent-failure-hunter | [agent-silent-failure-hunter.md](agent-silent-failure-hunter.md) | Review code for silent failures, swallowed errors, bad fallbacks, and missing error propagation. |
| agent-spec-miner | [agent-spec-miner.md](agent-spec-miner.md) | Extracts behavioral specs from existing codebases for OpenSpec. Produces flat Requirement and Invariant blocks with structured metadata (entities, enforced, id, test… |
| agent-tdd-guide | [agent-tdd-guide.md](agent-tdd-guide.md) | Test-Driven Development specialist enforcing write-tests-first methodology. Use PROACTIVELY when writing new features, fixing bugs, or refactoring code. Ensures 80%+… |
| agent-type-design-analyzer | [agent-type-design-analyzer.md](agent-type-design-analyzer.md) | Analyze type design for encapsulation, invariant expression, usefulness, and enforcement. |

### Команди (работни потоци) (19)

| Справка | Файл | За какво |
|---|---|---|
| cmd-epic-claim | [cmd-epic-claim.md](cmd-epic-claim.md) | Claim an epic issue, stamp coordination state, and sync local ownership. |
| cmd-epic-decompose | [cmd-epic-decompose.md](cmd-epic-decompose.md) | Break an epic into task children without creating task branches. |
| cmd-epic-publish | [cmd-epic-publish.md](cmd-epic-publish.md) | Publish a validated epic update back to the issue and local cache. |
| cmd-epic-review | [cmd-epic-review.md](cmd-epic-review.md) | Mark epic review requested, approved, or changes requested. |
| cmd-epic-sync | [cmd-epic-sync.md](cmd-epic-sync.md) | Sync epic issue bodies, labels, and local coordination snapshots from GitHub. |
| cmd-epic-unblock | [cmd-epic-unblock.md](cmd-epic-unblock.md) | Sweep blocked epic issues and move coordination state to ready when dependencies are closed. Does not reopen GitHub issues. |
| cmd-epic-validate | [cmd-epic-validate.md](cmd-epic-validate.md) | Check epic dependencies and record the result in coordination state. |
| cmd-feature-dev | [cmd-feature-dev.md](cmd-feature-dev.md) | Guided feature development with codebase understanding and architecture focus |
| cmd-plan-prd | [cmd-plan-prd.md](cmd-plan-prd.md) | Generate a lean, problem-first PRD and hand off to /plan for implementation planning. |
| cmd-pr | [cmd-pr.md](cmd-pr.md) | Create a GitHub PR from current branch with unpushed commits — discovers templates, analyzes changes, pushes |
| cmd-prp-commit | [cmd-prp-commit.md](cmd-prp-commit.md) | Quick commit with natural language file targeting — describe what to commit in plain English |
| cmd-prp-implement | [cmd-prp-implement.md](cmd-prp-implement.md) | Execute an implementation plan with rigorous validation loops |
| cmd-prp-plan | [cmd-prp-plan.md](cmd-prp-plan.md) | Create comprehensive feature implementation plan with codebase analysis and pattern extraction |
| cmd-prp-pr | [cmd-prp-pr.md](cmd-prp-pr.md) | Alias of /pr for the PRP workflow series. Use when creating a pull request mid-PRP workflow; otherwise use /pr. |
| cmd-prp-prd | [cmd-prp-prd.md](cmd-prp-prd.md) | Interactive PRD generator - problem-first, hypothesis-driven product spec with back-and-forth questioning |
| cmd-refactor-clean | [cmd-refactor-clean.md](cmd-refactor-clean.md) | Safely identify and remove dead code with verification after each change. |
| cmd-review-pr | [cmd-review-pr.md](cmd-review-pr.md) | Comprehensive PR review using specialized agents (code-reviewer, comment-analyzer, pr-test-analyzer, silent-failure-hunter, type-design-analyzer, code-simplifier). Use… |
| cmd-update-codemaps | [cmd-update-codemaps.md](cmd-update-codemaps.md) | Scan project structure and generate token-lean architecture codemaps. |
| cmd-update-docs | [cmd-update-docs.md](cmd-update-docs.md) | Sync documentation from source-of-truth files such as scripts, schemas, routes, and exports. |

### Умения (34)

| Справка | Файл | За какво |
|---|---|---|
| ai-regression-testing | [ai-regression-testing/guide.md](ai-regression-testing/guide.md) | Regression testing strategies for AI-assisted development. Sandbox-mode API testing without database dependencies, automated bug-check workflows, and patterns to catch… |
| architecture-decision-records | [architecture-decision-records/guide.md](architecture-decision-records/guide.md) | Capture architectural decisions as numbered ADR markdown files in docs/adr/ with context, alternatives considered, consequences, and an index README. Use when the user… |
| benchmark | [benchmark/guide.md](benchmark/guide.md) | Measure performance baselines and detect regressions across browser Core Web Vitals (LCP, INP, CLS, page weight), API endpoint latency percentiles, and build/test… |
| benchmark-methodology | [benchmark-methodology/guide.md](benchmark-methodology/guide.md) | Score a scoped competitor set into comparable profile cards: nine weighted dimensions (positioning, voice, visual craft, offer packaging, evidence,… |
| benchmark-optimization-loop | [benchmark-optimization-loop/guide.md](benchmark-optimization-loop/guide.md) | Turn a user's improvement goal into a bounded benchmark-guided loop: define success and hard constraints, establish a baseline, test one-hypothesis variants, and… |
| blueprint | [blueprint/guide.md](blueprint/guide.md) | Turn a one-line objective into a step-by-step construction plan for multi-session, multi-agent engineering projects: one-PR-sized steps with self-contained context… |
| brownfield-retrospective | [brownfield-retrospective/guide.md](brownfield-retrospective/guide.md) | Run the ECC engineering process retroactively against an existing project slice. Audit current state, reconstruct past decisions, produce a four-axis gap register… |
| browser-qa | [browser-qa/guide.md](browser-qa/guide.md) | Run automated post-deploy UI verification with a browser automation MCP (claude-in-chrome, Playwright, or Puppeteer): console-error and Core Web Vitals smoke checks,… |
| change-impact | [change-impact/guide.md](change-impact/guide.md) | Perform evidence-backed impact analysis before changing code, data, interfaces, or governance documents, then compare the planned impact with the actual diff after… |
| click-path-audit | [click-path-audit/guide.md](click-path-audit/guide.md) | Trace every user-facing button/touchpoint through its full state change sequence to find bugs where functions individually work but cancel each other out, produce wrong… |
| code-tour | [code-tour/guide.md](code-tour/guide.md) | Create CodeTour `.tour` files — persona-targeted, step-by-step walkthroughs with real file and line anchors. Use for onboarding tours, architecture walkthroughs, PR… |
| codebase-onboarding | [codebase-onboarding/guide.md](codebase-onboarding/guide.md) | Analyze an unfamiliar codebase and generate a structured onboarding guide with architecture map, key entry points, conventions, and a starter CLAUDE.md. Use when… |
| context-and-decisions | [context-and-decisions/guide.md](context-and-decisions/guide.md) | Govern stable domain context with a narrowly scoped CONTEXT.md when needed, and route hard-to-reverse decisions to ECC's existing architecture-decision-records skill.… |
| contract-first | [contract-first/guide.md](contract-first/guide.md) | Coordinate frontend/backend or service-to-service work through one authoritative machine-checkable contract (OpenAPI, AsyncAPI, Protocol Buffers, or JSON Schema), with… |
| conventional-commit-review | [conventional-commit-review/guide.md](conventional-commit-review/guide.md) | Reviews staged changes and drafts a Conventional Commits-compliant commit message with the right type, scope, and length. Use before committing, or when the user asks… |
| docs-governance | [docs-governance/guide.md](docs-governance/guide.md) | Route broad documentation-governance requests to existing ECC skills and run an opt-in, read-only audit of mapped documentation roles, links, ADR indexes, and evidence… |
| e2e-testing | [e2e-testing/guide.md](e2e-testing/guide.md) | Playwright E2E testing patterns, Page Object Model, configuration, CI/CD integration, artifact management, and flaky test strategies. Use when writing Playwright tests,… |
| inherit-legacy-style | [inherit-legacy-style/guide.md](inherit-legacy-style/guide.md) | Prevent AI style drift on legacy projects by scanning the codebase for implicit conventions, resolving conflicts with the operator one at a time, and writing an… |
| intent-driven-development | [intent-driven-development/guide.md](intent-driven-development/guide.md) | Turn ambiguous or high-impact product and engineering changes into scoped, verifiable acceptance criteria before or alongside implementation. Use when a user asks to… |
| issue-review | [issue-review/guide.md](issue-review/guide.md) | Review a GitHub issue the way /code-review reviews a PR. Fetches the issue with the gh CLI, checks the report against the current codebase, searches for duplicates and… |
| living-docs-governance | [living-docs-governance/guide.md](living-docs-governance/guide.md) | Keep a long-lived project's documentation from rotting by assigning existing project docs clear constitution, map, status, and history roles, then wiring the active… |
| metric-reconciliation | [metric-reconciliation/guide.md](metric-reconciliation/guide.md) | Reconcile two reports that disagree on the same metric before anyone acts on either number. Use when two dashboards, exports, APIs, or agent summaries show different… |
| module-governance | [module-governance/guide.md](module-governance/guide.md) | Establish or maintain a business module's local agent instructions, domain-context links, and interface ownership when implementing a new module or changing its… |
| module-regression | [module-regression/guide.md](module-regression/guide.md) | Govern cross-module regression in large repositories with a REGRESSION.md ledger that records each module's downstream consumers and executable acceptance command.… |
| product-capability | [product-capability/guide.md](product-capability/guide.md) | Translate PRD intent, roadmap asks, or product discussions into an implementation-ready capability plan that exposes constraints, invariants, interfaces, and unresolved… |
| product-lens | [product-lens/guide.md](product-lens/guide.md) | Validate the why before building through four product diagnostics — a YC-style product diagnostic that produces PRODUCT-BRIEF.md with a go/no-go recommendation, a… |
| production-audit | [production-audit/guide.md](production-audit/guide.md) | Local-evidence production readiness audit for shipped apps, pre-launch reviews, post-merge checks, and "what breaks in prod?" questions without sending repo data to an… |
| project-flow-ops | [project-flow-ops/guide.md](project-flow-ops/guide.md) | Operate execution flow across GitHub and Linear by triaging issues and pull requests, linking active work, and keeping GitHub public-facing while Linear remains the… |
| repo-scan | [repo-scan/guide.md](repo-scan/guide.md) | Bootstrap pointer that installs the external repo-scan skill from a pinned, reviewable commit. Use when repo-scan must be installed before running its cross-stack… |
| search-first | [search-first/guide.md](search-first/guide.md) | Research-before-coding workflow: search npm/PyPI, MCP servers, skills, and GitHub for existing tools before writing custom code, then adopt, extend, or build. Launches… |
| story-lifecycle | [story-lifecycle/guide.md](story-lifecycle/guide.md) | Manage a file-based epic → story → sprint development loop without requiring an external project management tool. Creates and tracks epics, breaks them into user… |
| tdd-workflow | [tdd-workflow/guide.md](tdd-workflow/guide.md) | Test-driven development workflow: write a failing test first, watch it fail, implement the smallest change to green, then refactor with 80%+ coverage across unit,… |
| test-collaboration | [test-collaboration/guide.md](test-collaboration/guide.md) | Inventory and govern a project's test assets. Connect requirements, business rules, risks, bugs, and cross-boundary contracts to stable TEST-IDs and executable evidence… |
| verification-loop | [verification-loop/guide.md](verification-loop/guide.md) | Verify coding changes with project-pinned build, type, lint, test, security, and diff checks. Use when verifying work after completing a feature or refactor, before… |

### Правила по език и рамка (1)

| Справка | Файл | За какво |
|---|---|---|
| rules-common | [rules-common.md](rules-common.md) | common: code-review, coding-style, development-workflow, git-workflow, patterns, security, testing |

## Сигурност по технологии

### Агенти (ревю и оправяне) (2)

| Справка | Файл | За какво |
|---|---|---|
| agent-healthcare-reviewer | [agent-healthcare-reviewer.md](agent-healthcare-reviewer.md) | Reviews healthcare application code for clinical safety, CDSS accuracy, PHI compliance, and medical data integrity. Specialized for EMR/EHR, clinical decision support,… |
| agent-security-reviewer | [agent-security-reviewer.md](agent-security-reviewer.md) | Security vulnerability detection and remediation specialist. Use PROACTIVELY after writing code that handles user input, authentication, API endpoints, or sensitive… |

### Умения (18)

| Справка | Файл | За какво |
|---|---|---|
| agent-security-hardening | [agent-security-hardening/guide.md](agent-security-hardening/guide.md) | Security hardening guidance for AI agent frameworks that process untrusted content, invoke tools, write workspace files, manage runtime identifiers, or handle… |
| defi-amm-security | [defi-amm-security/guide.md](defi-amm-security/guide.md) | Security checklist for Solidity AMM contracts, liquidity pools, and swap flows. Covers reentrancy, CEI ordering, donation or inflation attacks, oracle manipulation,… |
| django-security | [django-security/guide.md](django-security/guide.md) | Django security best practices, authentication, authorization, CSRF protection, SQL injection prevention, XSS prevention, and secure deployment configurations. Use when… |
| evm-token-decimals | [evm-token-decimals/guide.md](evm-token-decimals/guide.md) | Prevent silent decimal mismatch bugs across EVM chains. Covers runtime decimal lookup, chain-aware caching, bridged-token precision drift, and safe normalization for… |
| healthcare-phi-compliance | [healthcare-phi-compliance/guide.md](healthcare-phi-compliance/guide.md) | Protected Health Information (PHI) and PII compliance patterns for healthcare applications: data classification, row-level access control, tamper-proof audit trails,… |
| hipaa-compliance | [hipaa-compliance/guide.md](hipaa-compliance/guide.md) | HIPAA-specific entrypoint for healthcare privacy and security work. Use when a task is explicitly framed around HIPAA, PHI handling, covered entities, BAAs, breach… |
| laravel-security | [laravel-security/guide.md](laravel-security/guide.md) | Laravel security best practices — authentication, authorization, Eloquent safety, CSRF, XSS prevention, API security, and secure deployment configurations. Use when… |
| leanrea | [leanrea/guide.md](leanrea/guide.md) | Reverse engineers shipped software with bounded local CLI inspection. Covers PE headers, Electron archives, custom binary formats, SQLite databases, and JavaScript… |
| llm-trading-agent-security | [llm-trading-agent-security/guide.md](llm-trading-agent-security/guide.md) | Security patterns for autonomous trading agents with wallet or transaction authority. Covers prompt injection, spend limits, pre-send simulation, circuit breakers, MEV… |
| mcp-dependency-review | [mcp-dependency-review/guide.md](mcp-dependency-review/guide.md) | Statically review MCP configuration for mutable package references before approval or CI, without executing discovered MCP servers. Use when reviewing .mcp.json,… |
| nodejs-keccak256 | [nodejs-keccak256/guide.md](nodejs-keccak256/guide.md) | Prevent Ethereum hashing bugs in JavaScript and TypeScript. Node's sha3-256 is NIST SHA3, not Ethereum Keccak-256, and silently breaks selectors, signatures, storage… |
| perl-security | [perl-security/guide.md](perl-security/guide.md) | Comprehensive Perl security covering taint mode, input validation, safe process execution, DBI parameterized queries, web security (XSS/SQLi/CSRF), and perlcritic… |
| quarkus-security | [quarkus-security/guide.md](quarkus-security/guide.md) | Quarkus security implementation patterns: JWT and OIDC authentication, @RolesAllowed RBAC and SecurityIdentity checks, Bean Validation and custom validators,… |
| rails-security | [rails-security/guide.md](rails-security/guide.md) | Ruby on Rails security practices for Rails 7.1+ and 8.x apps. Covers production configuration, authentication, authorization, strong parameters, SQL injection, XSS and… |
| security-bounty-hunter | [security-bounty-hunter/guide.md](security-bounty-hunter/guide.md) | Hunt for exploitable, bounty-worthy security issues in repositories. Focuses on remotely reachable vulnerabilities that qualify for real reports instead of noisy… |
| security-review | [security-review/guide.md](security-review/guide.md) | Security review checklist and patterns for adding authentication, handling user input, managing secrets, creating API endpoints, or implementing payment and sensitive… |
| springboot-security | [springboot-security/guide.md](springboot-security/guide.md) | Spring Security best practices for authn/authz, validation, CSRF, secrets, headers, rate limiting, and dependency security in Java Spring Boot services. Use when… |
| web-perimeter-owasp-2025-audit | [web-perimeter-owasp-2025-audit/guide.md](web-perimeter-owasp-2025-audit/guide.md) | Passive, non-destructive web perimeter security auditing mapped to OWASP Top 10:2025 surface leads, CDN Unkeyed Header Web Cache Poisoning (X-Forwarded-Host), supply… |

### Ръководства (1)

| Справка | Файл | За какво |
|---|---|---|
| security-guide | [security-guide.md](security-guide.md) | The Shorthand Guide to Everything Agentic Security |

## Агентно инженерство

### Агенти (ревю и оправяне) (8)

| Справка | Файл | За какво |
|---|---|---|
| agent-agent-evaluator | [agent-agent-evaluator.md](agent-agent-evaluator.md) | Evaluates agent output against 5-axis quality rubric (accuracy, completeness, clarity, actionability, conciseness). Use after any non-trivial task when the user wants a… |
| agent-conversation-analyzer | [agent-conversation-analyzer.md](agent-conversation-analyzer.md) | Use this agent when analyzing conversation transcripts to find behaviors worth preventing with hooks. Triggered by /hookify without arguments. |
| agent-gan-evaluator | [agent-gan-evaluator.md](agent-gan-evaluator.md) | GAN Harness — Evaluator agent. Tests the live running application via Playwright, scores against rubric, and provides actionable feedback to the Generator. |
| agent-gan-generator | [agent-gan-generator.md](agent-gan-generator.md) | GAN Harness — Generator agent. Implements features according to the spec, reads evaluator feedback, and iterates until quality threshold is met. |
| agent-gan-planner | [agent-gan-planner.md](agent-gan-planner.md) | GAN Harness — Planner agent. Expands a one-line prompt into a full product specification with features, sprints, evaluation criteria, and design direction. |
| agent-harness-optimizer | [agent-harness-optimizer.md](agent-harness-optimizer.md) | Improve local agent-harness configuration reliability and cost using eval-driven grading (pass@k/pass^k) derived from the eval-harness skill. |
| agent-loop-operator | [agent-loop-operator.md](agent-loop-operator.md) | Operate autonomous agent loops, monitor progress, and intervene safely when loops stall. |
| agent-rag-pipeline-reviewer | [agent-rag-pipeline-reviewer.md](agent-rag-pipeline-reviewer.md) | Reviews RAG (Retrieval-Augmented Generation) pipelines for retrieval quality, chunking strategy, embedding choices, and evaluation coverage. Invoke when the user… |

### Команди (работни потоци) (3)

| Справка | Файл | За какво |
|---|---|---|
| cmd-gan-build | [cmd-gan-build.md](cmd-gan-build.md) | Run a generator/evaluator build loop for implementation tasks with bounded iterations and scoring. |
| cmd-gan-design | [cmd-gan-design.md](cmd-gan-design.md) | Run a generator/evaluator design loop for frontend or visual work with bounded iterations and scoring. |
| cmd-harness-audit | [cmd-harness-audit.md](cmd-harness-audit.md) | Run a deterministic repository harness audit and return a prioritized scorecard. Use for a deterministic overall repo-readiness scorecard; for a security-specific audit… |

### Умения (49)

| Справка | Файл | За какво |
|---|---|---|
| agent-architecture-audit | [agent-architecture-audit/guide.md](agent-architecture-audit/guide.md) | Full-stack diagnostic for agent and LLM applications. Audits the 12-layer agent stack for wrapper regression, memory pollution, tool discipline failures, hidden repair… |
| agent-eval | [agent-eval/guide.md](agent-eval/guide.md) | Head-to-head comparison of coding agents (Claude Code, Aider, Codex, etc.) on custom tasks with pass rate, cost, time, and consistency metrics. Use when choosing… |
| agent-harness-construction | [agent-harness-construction/guide.md](agent-harness-construction/guide.md) | Design and optimize AI agent action spaces, tool definitions, and observation formatting for higher completion rates. Use when defining or revising an agent's tool set,… |
| agent-introspection-debugging | [agent-introspection-debugging/guide.md](agent-introspection-debugging/guide.md) | Structured self-debugging workflow for AI agent failures using capture, diagnosis, contained recovery, and introspection reports. Use when an agent run fails and you… |
| agent-runtime-gateway-smoke-test | [agent-runtime-gateway-smoke-test/guide.md](agent-runtime-gateway-smoke-test/guide.md) | Verify a local agent API, temporary gateway tunnel, and remote sandbox callback with a tool-free task, then restore the original app connection. |
| agent-self-evaluation | [agent-self-evaluation/guide.md](agent-self-evaluation/guide.md) | Use after completing any non-trivial task. The agent self-rates its output on 5 axes — accuracy, completeness, clarity, actionability, conciseness — with concrete… |
| agentic-engineering | [agentic-engineering/guide.md](agentic-engineering/guide.md) | Operate as an agentic engineer using eval-first execution, decomposition, and cost-aware model routing. Use when planning or executing engineering work that agents will… |
| agentic-os | [agentic-os/guide.md](agentic-os/guide.md) | Build persistent multi-agent operating systems on Claude Code. Covers kernel architecture, specialist agents, slash commands, file-based memory, scheduled automation,… |
| ai-first-engineering | [ai-first-engineering/guide.md](ai-first-engineering/guide.md) | Engineering operating model for teams where AI agents generate a large share of implementation output. Use when setting team process, review gates, or ownership rules… |
| autonomous-agent-harness | [autonomous-agent-harness/guide.md](autonomous-agent-harness/guide.md) | Transform Claude Code into a fully autonomous agent system with persistent memory, scheduled operations, computer use, and task queuing. Replaces standalone agent… |
| autonomous-loops | [autonomous-loops/guide.md](autonomous-loops/guide.md) | Patterns and architectures for autonomous Claude Code loops — from simple sequential pipelines to RFC-driven multi-agent DAG systems. Retained for compatibility only:… |
| config-gc | [config-gc/guide.md](config-gc/guide.md) | Garbage collection for your Claude Code configuration. Periodically scans ~/.claude (skills, memory, hooks, permissions, MCP servers, caches) for redundant, stale,… |
| config-health | [config-health/guide.md](config-health/guide.md) | Runtime configuration integrity monitoring for Claude Code. Detects config drift, rule staleness, and hook wiring gaps at startup, with an optional per-tool mode.… |
| context-budget | [context-budget/guide.md](context-budget/guide.md) | Routes live context checks to the native Codex or Claude Code meter without scanning files, and performs a bounded static component audit only when explicitly… |
| continuous-agent-loop | [continuous-agent-loop/guide.md](continuous-agent-loop/guide.md) | Patterns for continuous autonomous agent loops with quality gates, evals, and recovery controls. Use when running an agent loop that must self-check, gate on evals, and… |
| continuous-learning | [continuous-learning/guide.md](continuous-learning/guide.md) | [DEPRECATED - use continuous-learning-v2] Legacy v1 stop-hook skill extractor. v2 is a strict superset with instinct-based, project-scoped, hook-reliable learning. Do… |
| continuous-learning-v2 | [continuous-learning-v2/guide.md](continuous-learning-v2/guide.md) | Instinct-based learning system that observes sessions via hooks, creates atomic instincts with confidence scoring, and evolves them into skills/commands/agents. v2.1… |
| cost-aware-llm-pipeline | [cost-aware-llm-pipeline/guide.md](cost-aware-llm-pipeline/guide.md) | Cost optimization patterns for LLM API usage — model routing by task complexity, budget tracking, retry logic, and prompt caching. Use when LLM spend needs to come… |
| cost-tracking | [cost-tracking/guide.md](cost-tracking/guide.md) | Track and report Claude Code token usage, spending, and budgets from the local ECC cost-tracker metrics log. Use when the user asks about costs, spending, usage,… |
| council | [council/guide.md](council/guide.md) | Convene a four-voice council for ambiguous decisions, tradeoffs, and go/no-go calls. Use when multiple valid paths exist and you need structured disagreement before… |
| counterparty-channel-discipline | [counterparty-channel-discipline/guide.md](counterparty-channel-discipline/guide.md) | Per-channel strict prompts, mention gating, silent observation, and a communication autonomy policy for agents that sit in shared channels with external counterparties.… |
| delivery-gate | [delivery-gate/guide.md](delivery-gate/guide.md) | Stop hook that blocks Claude from finishing until quality checks pass. Detects rationalization patterns (surface text heuristics), stale learning logs (filesystem… |
| dev-team | [dev-team/guide.md](dev-team/guide.md) | Simulate a collaborative dev team session where multiple role-based personas (PM, Architect, Developer, QA) respond to the same problem together in one session. Use… |
| dmux-workflows | [dmux-workflows/guide.md](dmux-workflows/guide.md) | Multi-agent orchestration using dmux (tmux pane manager for AI agents). Patterns for parallel agent workflows across Claude Code, Codex, OpenCode, and other harnesses.… |
| dynamic-workflow-mode | [dynamic-workflow-mode/guide.md](dynamic-workflow-mode/guide.md) | Design task-local harnesses, eval gates, and reusable skill extraction for Claude dynamic workflow mode and other adaptive agent harnesses. Use when building a… |
| enterprise-agent-ops | [enterprise-agent-ops/guide.md](enterprise-agent-ops/guide.md) | Operational controls for long-lived or cloud-hosted agent systems — runtime lifecycle (start, pause, stop, restart), observability (logs, metrics, traces),… |
| eval-harness | [eval-harness/guide.md](eval-harness/guide.md) | Eval-driven development (EDD) framework for AI coding sessions — define capability and regression evals before coding, grade with code-based, model-based, rule, or… |
| gan-style-harness | [gan-style-harness/guide.md](gan-style-harness/guide.md) | GAN-inspired Generator-Evaluator agent harness for building high-quality applications autonomously. Based on Anthropic's March 2026 harness design paper. Use when a… |
| gateguard | [gateguard/guide.md](gateguard/guide.md) | PreToolUse fact-forcing gate that denies the first Edit/Write/Bash (including MultiEdit and NotebookEdit) attempt until the agent presents concrete facts (importers,… |
| growth-log | [growth-log/guide.md](growth-log/guide.md) | Write growth log entries that extract reusable patterns from completed work — root cause, transferable rule, and a recognizable signal — instead of diary-style event… |
| iterative-retrieval | [iterative-retrieval/guide.md](iterative-retrieval/guide.md) | Pattern for progressively refining context retrieval to solve the subagent context problem. Use when a subagent lacks the context it needs and retrieval must be refined… |
| loop-design-check | [loop-design-check/guide.md](loop-design-check/guide.md) | Design a goal-oriented agent loop or review one for failure modes: spinning, Goodhart-gaming the verifier, or running a wrong answer to completion. Covers… |
| mcp-server-patterns | [mcp-server-patterns/guide.md](mcp-server-patterns/guide.md) | Build MCP servers with Node/TypeScript SDK — tools, resources, prompts, Zod validation, stdio vs Streamable HTTP. Use Context7 or official MCP docs for latest API. Use… |
| operator-approval-loop | [operator-approval-loop/guide.md](operator-approval-loop/guide.md) | Operator approval contract with internal filing notices for agent-drafted outbound messages, hashed drafts, epoch-keyed decisions, durable delivery claims and receipts,… |
| parallel-execution-optimizer | [parallel-execution-optimizer/guide.md](parallel-execution-optimizer/guide.md) | Speed up a task by turning it into a dependency graph of parallel lanes with a lane matrix, batched reads and checks, write surfaces isolated by file, worktree, branch,… |
| plan-orchestrate | [plan-orchestrate/guide.md](plan-orchestrate/guide.md) | Read a plan document, decompose it into steps, classify each step, and emit the ready-to-paste ECC slash command for that step, carrying the step identifier and scope… |
| prompt-caching-strategy | [prompt-caching-strategy/guide.md](prompt-caching-strategy/guide.md) | Optimize LLM prompt caching hit rate to reduce API costs and improve latency. Analyzes prompt structure, identifies cacheable vs non-cacheable content, and recommends… |
| prompt-optimizer | [prompt-optimizer/guide.md](prompt-optimizer/guide.md) | Analyze draft prompts, detect intent and missing context, match ECC commands, skills, and agents, and output a ready-to-paste optimized prompt with diagnosis and… |
| ralphinho-rfc-pipeline | [ralphinho-rfc-pipeline/guide.md](ralphinho-rfc-pipeline/guide.md) | Split an RFC into a multi-agent execution DAG — decompose into work units with dependencies and acceptance tests, run research, plan, implement, test, and review per… |
| recursive-decision-ledger | [recursive-decision-ledger/guide.md](recursive-decision-ledger/guide.md) | Run repeated rollouts ("Prime Gauss" style recursive prompting) while keeping an append-only decision ledger of trials, marks, coherence checks, and promotion gates, so… |
| rules-distill | [rules-distill/guide.md](rules-distill/guide.md) | Scan skills to extract cross-cutting principles and distill them into rules — append, revise, or create new rule files. Use when the same principle keeps recurring… |
| safety-guard | [safety-guard/guide.md](safety-guard/guide.md) | Guard against destructive operations with three modes: Careful intercepts dangerous commands (rm -rf, git push --force, DROP TABLE) for confirmation, Freeze locks… |
| santa-method | [santa-method/guide.md](santa-method/guide.md) | Multi-agent adversarial verification: two independent reviewers with the same rubric must both pass before output ships, with a fix-and-re-review convergence loop and… |
| skill-comply | [skill-comply/guide.md](skill-comply/guide.md) | Visualize whether skills, rules, and agent definitions are actually followed — auto-generates scenarios at 3 prompt strictness levels, runs agents, classifies… |
| skill-scout | [skill-scout/guide.md](skill-scout/guide.md) | Search existing local, marketplace, GitHub, and web skill sources before creating a new skill. Use when the user wants to create, build, fork, or find a skill for a… |
| skill-stocktake | [skill-stocktake/guide.md](skill-stocktake/guide.md) | Use when auditing Claude skills and commands for quality. Supports Quick Scan (changed skills only) and Full Stocktake modes with sequential subagent batch evaluation. |
| strategic-compact | [strategic-compact/guide.md](strategic-compact/guide.md) | Suggests manual context compaction at logical intervals to preserve context through task phases rather than arbitrary auto-compaction. Use when a session is approaching… |
| team-agent-orchestration | [team-agent-orchestration/guide.md](team-agent-orchestration/guide.md) | Run team-based orchestration for agent squads: work items with owners and scope, agent Kanban state, branch isolation, control pane visibility, and merge gates. Use… |
| team-builder | [team-builder/guide.md](team-builder/guide.md) | Interactive picker that discovers available agent personas via the claude agents command and agents/ markdown globs, groups them into domains, has the user select up to… |

### Ръководства (2)

| Справка | Файл | За какво |
|---|---|---|
| longform-guide | [longform-guide.md](longform-guide.md) | The Longform Guide to ECC |
| shortform-guide | [shortform-guide.md](shortform-guide.md) | The Shorthand Guide to ECC |
