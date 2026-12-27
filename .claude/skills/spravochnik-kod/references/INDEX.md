# Указател — spravochnik-kod

Описанията са от източника (английски). Чети само нужната справка.

## Езици и сървърни рамки

### Агенти (ревю и оправяне) (20)

| Справка | Файл | За какво |
|---|---|---|
| agent-build-error-resolver | [agent-build-error-resolver.md](agent-build-error-resolver.md) | Build and TypeScript error resolution specialist. Use PROACTIVELY when build fails or type errors occur. Fixes build/type errors only with minimal diffs, no… |
| agent-cpp-build-resolver | [agent-cpp-build-resolver.md](agent-cpp-build-resolver.md) | C++ build, CMake, and compilation error resolution specialist. Fixes build errors, linker issues, and template errors with minimal changes. Use when C++ builds fail. |
| agent-cpp-reviewer | [agent-cpp-reviewer.md](agent-cpp-reviewer.md) | Expert C++ code reviewer specializing in memory safety, modern C++ idioms, concurrency, and performance. Use for all C++ code changes. MUST BE USED for C++ projects. |
| agent-csharp-reviewer | [agent-csharp-reviewer.md](agent-csharp-reviewer.md) | Expert C# code reviewer specializing in .NET conventions, async patterns, security, nullable reference types, and performance. Use for all C# code changes. MUST BE USED… |
| agent-django-build-resolver | [agent-django-build-resolver.md](agent-django-build-resolver.md) | Django/Python build, migration, and dependency error resolution specialist. Fixes pip/Poetry errors, migration conflicts, import errors, Django configuration issues,… |
| agent-django-reviewer | [agent-django-reviewer.md](agent-django-reviewer.md) | Expert Django code reviewer specializing in ORM correctness, DRF patterns, migration safety, security misconfigurations, and production-grade Django practices. Use for… |
| agent-fastapi-reviewer | [agent-fastapi-reviewer.md](agent-fastapi-reviewer.md) | Reviews FastAPI applications for async correctness, dependency injection, Pydantic schemas, security, OpenAPI quality, testing, and production readiness. |
| agent-fsharp-reviewer | [agent-fsharp-reviewer.md](agent-fsharp-reviewer.md) | Expert F# code reviewer specializing in functional idioms, type safety, pattern matching, computation expressions, and performance. Use for all F# code changes. MUST BE… |
| agent-go-build-resolver | [agent-go-build-resolver.md](agent-go-build-resolver.md) | Go build, vet, and compilation error resolution specialist. Fixes build errors, go vet issues, and linter warnings with minimal changes. Use when Go builds fail. |
| agent-go-reviewer | [agent-go-reviewer.md](agent-go-reviewer.md) | Expert Go code reviewer specializing in idiomatic Go, concurrency patterns, error handling, and performance. Use for all Go code changes. MUST BE USED for Go projects. |
| agent-java-build-resolver | [agent-java-build-resolver.md](agent-java-build-resolver.md) | Java/Maven/Gradle build, compilation, and dependency error resolution specialist. Automatically detects Spring Boot or Quarkus and applies framework-specific fixes.… |
| agent-java-reviewer | [agent-java-reviewer.md](agent-java-reviewer.md) | Expert Java code reviewer for Spring Boot and Quarkus projects. Automatically detects the framework and applies the appropriate review rules. Covers layered… |
| agent-kotlin-build-resolver | [agent-kotlin-build-resolver.md](agent-kotlin-build-resolver.md) | Kotlin/Gradle build, compilation, and dependency error resolution specialist. Fixes build errors, Kotlin compiler errors, and Gradle issues with minimal changes. Use… |
| agent-kotlin-reviewer | [agent-kotlin-reviewer.md](agent-kotlin-reviewer.md) | Kotlin and Android/KMP code reviewer. Reviews Kotlin code for idiomatic patterns, coroutine safety, Compose best practices, clean architecture violations, and common… |
| agent-php-reviewer | [agent-php-reviewer.md](agent-php-reviewer.md) | Expert PHP code reviewer specializing in PSR-12 compliance, PHP type system, Eloquent ORM patterns, security, and performance. Use for all PHP code changes. MUST BE… |
| agent-python-reviewer | [agent-python-reviewer.md](agent-python-reviewer.md) | Expert Python code reviewer specializing in PEP 8 compliance, Pythonic idioms, type hints, security, and performance. Use for all Python code changes. MUST BE USED for… |
| agent-ruby-reviewer | [agent-ruby-reviewer.md](agent-ruby-reviewer.md) | Expert Ruby and Rails code reviewer specializing in idiomatic Ruby, Active Record query safety, Rails security defaults, and RSpec/Minitest quality. Use for all Ruby… |
| agent-rust-build-resolver | [agent-rust-build-resolver.md](agent-rust-build-resolver.md) | Rust build, compilation, and dependency error resolution specialist. Fixes cargo build errors, borrow checker issues, and Cargo.toml problems with minimal changes. Use… |
| agent-rust-reviewer | [agent-rust-reviewer.md](agent-rust-reviewer.md) | Expert Rust code reviewer specializing in ownership, lifetimes, error handling, unsafe usage, and idiomatic patterns. Use for all Rust code changes. MUST BE USED for… |
| agent-typescript-reviewer | [agent-typescript-reviewer.md](agent-typescript-reviewer.md) | Expert TypeScript/JavaScript code reviewer specializing in type safety, async correctness, Node/web security, and idiomatic patterns. Use for all TypeScript and… |

### Умения (48)

| Справка | Файл | За какво |
|---|---|---|
| api-design | [api-design/guide.md](api-design/guide.md) | REST API design patterns including resource naming, status codes, pagination, filtering, error responses, versioning, and rate limiting for production APIs. Use when… |
| backend-patterns | [backend-patterns/guide.md](backend-patterns/guide.md) | Backend architecture patterns, API design, database optimization, and server-side best practices for Node.js, Express, and Next.js API routes. Use when building or… |
| bun-runtime | [bun-runtime/guide.md](bun-runtime/guide.md) | Bun as runtime, package manager, bundler, and test runner. When to choose Bun vs Node, migration notes, and Vercel support. |
| coding-standards | [coding-standards/guide.md](coding-standards/guide.md) | Baseline cross-project coding conventions for naming, readability, immutability, and code-quality review. Use detailed frontend or backend skills for framework-specific… |
| content-hash-cache-pattern | [content-hash-cache-pattern/guide.md](content-hash-cache-pattern/guide.md) | Cache expensive file processing results using SHA-256 content hashes — path-independent, auto-invalidating, with service layer separation. Use when repeated file… |
| cpp-coding-standards | [cpp-coding-standards/guide.md](cpp-coding-standards/guide.md) | C++ coding standards based on the C++ Core Guidelines (isocpp.github.io). Use when writing, reviewing, or refactoring C++ code to enforce modern, safe, and idiomatic… |
| cpp-testing | [cpp-testing/guide.md](cpp-testing/guide.md) | Use only when writing/updating/fixing C++ tests, configuring GoogleTest/CTest, diagnosing failing or flaky tests, or adding coverage/sanitizers. |
| csharp-testing | [csharp-testing/guide.md](csharp-testing/guide.md) | C# and .NET testing patterns with xUnit, FluentAssertions, mocking, integration tests, and test organization best practices. Use when writing or reviewing xUnit tests,… |
| django-celery | [django-celery/guide.md](django-celery/guide.md) | Django + Celery async task patterns — configuration, task design, beat scheduling, retries, canvas workflows, monitoring, and testing. Use when adding background jobs,… |
| django-patterns | [django-patterns/guide.md](django-patterns/guide.md) | Django architecture patterns, REST API design with DRF, ORM best practices, caching, signals, middleware, and production-grade Django apps. Use when building or… |
| django-tdd | [django-tdd/guide.md](django-tdd/guide.md) | Django testing strategies with pytest-django, TDD methodology, factory_boy, mocking, coverage, and testing Django REST Framework APIs. Use when writing Django or DRF… |
| django-verification | [django-verification/guide.md](django-verification/guide.md) | Run the full Django verification loop — environment check, mypy/ruff/black linting, migration safety, pytest with coverage targets, pip-audit and bandit security scans,… |
| dotnet-patterns | [dotnet-patterns/guide.md](dotnet-patterns/guide.md) | Idiomatic C# and .NET patterns, conventions, dependency injection, async/await, and best practices for building robust, maintainable .NET applications. Use when writing… |
| error-handling | [error-handling/guide.md](error-handling/guide.md) | Patterns for robust error handling across TypeScript, Python, and Go. Covers typed errors, error boundaries, retries, circuit breakers, and user-facing error messages.… |
| fastapi-patterns | [fastapi-patterns/guide.md](fastapi-patterns/guide.md) | FastAPI best practices covering project structure, Pydantic v2 schemas, dependency injection, async handlers, authentication, authorization, transactional service… |
| fsharp-testing | [fsharp-testing/guide.md](fsharp-testing/guide.md) | F# testing patterns with xUnit, FsUnit, Unquote, FsCheck property-based testing, integration tests, and test organization best practices. Use when writing F# tests with… |
| golang-patterns | [golang-patterns/guide.md](golang-patterns/guide.md) | Idiomatic Go patterns, best practices, and conventions for building robust, efficient, and maintainable Go applications. Use when writing or reviewing Go code and… |
| golang-testing | [golang-testing/guide.md](golang-testing/guide.md) | Go testing patterns including table-driven tests, subtests, benchmarks, fuzzing, and test coverage. Follows TDD methodology with idiomatic Go practices. Use when… |
| hexagonal-architecture | [hexagonal-architecture/guide.md](hexagonal-architecture/guide.md) | Design, implement, and refactor Ports & Adapters systems with clear domain boundaries, dependency inversion, and testable use-case orchestration across TypeScript,… |
| java-coding-standards | [java-coding-standards/guide.md](java-coding-standards/guide.md) | Java coding standards for Spring Boot and Quarkus services: naming, immutability, Optional usage, streams, exceptions, generics, CDI, reactive patterns, and project… |
| jpa-patterns | [jpa-patterns/guide.md](jpa-patterns/guide.md) | JPA/Hibernate patterns for entity design, relationships, query optimization, transactions, auditing, indexing, pagination, and pooling in Spring Boot. Use when… |
| kotlin-coroutines-flows | [kotlin-coroutines-flows/guide.md](kotlin-coroutines-flows/guide.md) | Kotlin Coroutines and Flow patterns for Android and KMP — structured concurrency, Flow operators, StateFlow, error handling, and testing. Use when writing coroutines or… |
| kotlin-exposed-patterns | [kotlin-exposed-patterns/guide.md](kotlin-exposed-patterns/guide.md) | JetBrains Exposed ORM patterns including DSL queries, DAO pattern, transactions, HikariCP connection pooling, Flyway migrations, and repository pattern. Use when… |
| kotlin-ktor-patterns | [kotlin-ktor-patterns/guide.md](kotlin-ktor-patterns/guide.md) | Ktor server patterns including routing DSL, plugins, authentication, Koin DI, kotlinx.serialization, WebSockets, and testApplication testing. Use when building a Ktor… |
| kotlin-patterns | [kotlin-patterns/guide.md](kotlin-patterns/guide.md) | Idiomatic Kotlin patterns, best practices, and conventions for building robust, efficient, and maintainable Kotlin applications with coroutines, null safety, and DSL… |
| kotlin-testing | [kotlin-testing/guide.md](kotlin-testing/guide.md) | Kotlin testing patterns with Kotest, MockK, coroutine testing, property-based testing, and Kover coverage. Follows TDD methodology with idiomatic Kotlin practices. Use… |
| laravel-patterns | [laravel-patterns/guide.md](laravel-patterns/guide.md) | Laravel architecture patterns, routing/controllers, Eloquent ORM, service layers, queues, events, caching, and API resources for production apps. Use when building or… |
| laravel-plugin-discovery | [laravel-plugin-discovery/guide.md](laravel-plugin-discovery/guide.md) | Discover and evaluate Laravel packages via LaraPlugins.io MCP. Use when the user wants to find plugins, check package health, or assess Laravel/PHP compatibility. |
| laravel-tdd | [laravel-tdd/guide.md](laravel-tdd/guide.md) | Laravel testing strategies with PHPUnit, Pest, model factories, HTTP tests, Sanctum authentication testing, mocking, and coverage. Use when writing Laravel tests with… |
| laravel-verification | [laravel-verification/guide.md](laravel-verification/guide.md) | Verification loop for Laravel projects: env checks, linting, static analysis, tests with coverage, security scans, and deployment readiness. Use when verifying a… |
| mybatis-patterns | [mybatis-patterns/guide.md](mybatis-patterns/guide.md) | MyBatis and MyBatis-Spring patterns for mapper design, XML and annotation SQL, result mapping, dynamic SQL safety, transactions, batching, pagination, and query… |
| nestjs-patterns | [nestjs-patterns/guide.md](nestjs-patterns/guide.md) | NestJS architecture patterns for modules, controllers, providers, DTO validation, guards, interceptors, config, and production-grade TypeScript backends. Use when… |
| perl-patterns | [perl-patterns/guide.md](perl-patterns/guide.md) | Modern Perl 5.36+ idioms, best practices, and conventions for building robust, maintainable Perl applications. Use when writing or reviewing modern Perl 5.36+ code. |
| perl-testing | [perl-testing/guide.md](perl-testing/guide.md) | Perl testing patterns using Test2::V0, Test::More, prove runner, mocking, coverage with Devel::Cover, and TDD methodology. Use when writing Perl tests with Test2::V0 or… |
| python-patterns | [python-patterns/guide.md](python-patterns/guide.md) | Pythonic idioms, PEP 8 standards, type hints, and best practices for building robust, efficient, and maintainable Python applications. Use when writing or reviewing… |
| python-testing | [python-testing/guide.md](python-testing/guide.md) | Python testing strategies using pytest, TDD methodology, fixtures, mocking, parametrization, and coverage requirements. Use when writing pytest tests — fixtures, mocks,… |
| quarkus-patterns | [quarkus-patterns/guide.md](quarkus-patterns/guide.md) | Quarkus 3.x LTS architecture patterns with Camel for messaging, RESTful API design, CDI services, data access with Panache, and async processing. Use for Java Quarkus… |
| quarkus-tdd | [quarkus-tdd/guide.md](quarkus-tdd/guide.md) | Test-driven development for Quarkus 3.x LTS using JUnit 5, Mockito, REST Assured, Camel testing, and JaCoCo. Use when adding features, fixing bugs, or refactoring… |
| quarkus-verification | [quarkus-verification/guide.md](quarkus-verification/guide.md) | Verification loop for Quarkus projects: build, static analysis (Checkstyle, PMD, SpotBugs), tests with JaCoCo coverage, OWASP dependency and container security scans,… |
| rails-patterns | [rails-patterns/guide.md](rails-patterns/guide.md) | Ruby on Rails framework patterns for Rails 7.1+ and 8.x apps. Covers the directory contract, skinny controllers with service objects, form objects, query objects,… |
| regex-vs-llm-structured-text | [regex-vs-llm-structured-text/guide.md](regex-vs-llm-structured-text/guide.md) | Decision framework for parsing structured text (quizzes, forms, invoices, receipts, tables) with a hybrid regex-first pipeline — regex extraction handles 95%+ cheaply,… |
| rust-patterns | [rust-patterns/guide.md](rust-patterns/guide.md) | Idiomatic Rust patterns, ownership, error handling, traits, concurrency, and best practices for building safe, performant applications. Use when writing or reviewing… |
| rust-testing | [rust-testing/guide.md](rust-testing/guide.md) | Rust testing patterns including unit tests, integration tests, async testing, property-based testing, mocking, and coverage. Follows TDD methodology. Use when writing… |
| springboot-patterns | [springboot-patterns/guide.md](springboot-patterns/guide.md) | Spring Boot architecture patterns, REST API design, layered services, data access, caching, async processing, and logging. Use for Java Spring Boot backend work. Use… |
| springboot-tdd | [springboot-tdd/guide.md](springboot-tdd/guide.md) | Test-driven development for Spring Boot using JUnit 5, Mockito, MockMvc, Testcontainers, and JaCoCo. Use when adding features, fixing bugs, or refactoring. |
| springboot-verification | [springboot-verification/guide.md](springboot-verification/guide.md) | Run the full Spring Boot verification loop — Maven or Gradle build, SpotBugs, PMD, and Checkstyle static analysis, unit and Testcontainers integration tests with JaCoCo… |
| tinystruct-patterns | [tinystruct-patterns/guide.md](tinystruct-patterns/guide.md) | Expert guidance for developing with the tinystruct Java framework. Use when working on the tinystruct codebase or any project built on tinystruct — including generating… |
| typescript-patterns | [typescript-patterns/guide.md](typescript-patterns/guide.md) | TypeScript patterns for strict, type-safe, maintainable code in modern TypeScript and JavaScript applications. Covers strict compiler configuration, type design,… |

### Правила по език и рамка (12)

| Справка | Файл | За какво |
|---|---|---|
| rules-cpp | [rules-cpp.md](rules-cpp.md) | cpp: coding-style, hooks, patterns, security, testing |
| rules-csharp | [rules-csharp.md](rules-csharp.md) | csharp: coding-style, hooks, patterns, security, testing |
| rules-fsharp | [rules-fsharp.md](rules-fsharp.md) | fsharp: coding-style, hooks, patterns, security, testing |
| rules-golang | [rules-golang.md](rules-golang.md) | golang: coding-style, hooks, patterns, security, testing |
| rules-java | [rules-java.md](rules-java.md) | java: coding-style, hooks, patterns, security, testing |
| rules-kotlin | [rules-kotlin.md](rules-kotlin.md) | kotlin: coding-style, hooks, patterns, security, testing |
| rules-perl | [rules-perl.md](rules-perl.md) | perl: coding-style, hooks, patterns, security, testing |
| rules-php | [rules-php.md](rules-php.md) | php: coding-style, hooks, patterns, security, testing |
| rules-python | [rules-python.md](rules-python.md) | python: coding-style, fastapi, hooks, patterns, security, testing |
| rules-ruby | [rules-ruby.md](rules-ruby.md) | ruby: coding-style, hooks, patterns, security, testing |
| rules-rust | [rules-rust.md](rules-rust.md) | rust: coding-style, hooks, patterns, security, testing |
| rules-typescript | [rules-typescript.md](rules-typescript.md) | typescript: coding-style, hooks, patterns, security, testing |

## Интерфейси: уеб, мобилни, десктоп и игри

### Агенти (ревю и оправяне) (10)

| Справка | Файл | За какво |
|---|---|---|
| agent-a11y-architect | [agent-a11y-architect.md](agent-a11y-architect.md) | Accessibility Architect specializing in WCAG 2.2 compliance for Web and Native platforms. Use PROACTIVELY when designing UI components, establishing design systems, or… |
| agent-dart-build-resolver | [agent-dart-build-resolver.md](agent-dart-build-resolver.md) | Dart/Flutter build, analysis, and dependency error resolution specialist. Fixes `dart analyze` errors, Flutter compilation failures, pub dependency conflicts, and… |
| agent-flutter-reviewer | [agent-flutter-reviewer.md](agent-flutter-reviewer.md) | Flutter and Dart code reviewer. Reviews Flutter code for widget best practices, state management patterns, Dart idioms, performance pitfalls, accessibility, and clean… |
| agent-gdscript-reviewer | [agent-gdscript-reviewer.md](agent-gdscript-reviewer.md) | Expert GDScript and Godot 4 code reviewer specializing in static typing, scene and node design, signals, lifecycle safety, resources, and performance. Use for all… |
| agent-harmonyos-app-resolver | [agent-harmonyos-app-resolver.md](agent-harmonyos-app-resolver.md) | HarmonyOS application development expert specializing in ArkTS and ArkUI. Reviews code for V2 state management compliance, Navigation routing patterns, API usage, and… |
| agent-react-build-resolver | [agent-react-build-resolver.md](agent-react-build-resolver.md) | Diagnose and fix React build failures across Vite, webpack, Next.js, CRA, Parcel, esbuild, and Bun. Handles JSX/TSX compile errors, hydration mismatches, server/client… |
| agent-react-reviewer | [agent-react-reviewer.md](agent-react-reviewer.md) | Expert React/JSX code reviewer specializing in hook correctness, render performance, server/client component boundaries, accessibility, and React-specific security. Use… |
| agent-swift-build-resolver | [agent-swift-build-resolver.md](agent-swift-build-resolver.md) | Swift/Xcode build, compilation, and dependency error resolution specialist. Fixes swift build errors, Xcode build failures, SPM dependency issues, and code signing… |
| agent-swift-reviewer | [agent-swift-reviewer.md](agent-swift-reviewer.md) | Expert Swift code reviewer specializing in protocol-oriented design, value semantics, ARC memory management, Swift Concurrency, and idiomatic patterns. Use for all… |
| agent-vue-reviewer | [agent-vue-reviewer.md](agent-vue-reviewer.md) | Expert Vue.js code reviewer specializing in Composition API correctness, reactivity pitfalls, component architecture, template security, and Vue-specific performance.… |

### Умения (35)

| Справка | Файл | За какво |
|---|---|---|
| accessibility | [accessibility/guide.md](accessibility/guide.md) | Design, implement, and audit accessible UI to WCAG 2.2 Level AA across Web, iOS, and Android — semantic ARIA roles and labels, accessibility traits and hints, focus… |
| android-clean-architecture | [android-clean-architecture/guide.md](android-clean-architecture/guide.md) | Clean Architecture patterns for Android and Kotlin Multiplatform projects — module structure, dependency rules, UseCases, Repositories, and data layer patterns. Use… |
| angular-developer | [angular-developer/guide.md](angular-developer/guide.md) | Generates Angular code and provides architectural guidance. Trigger when creating projects, components, or services, or for best practices on reactivity (signals,… |
| blender-motion-state-inspection | [blender-motion-state-inspection/guide.md](blender-motion-state-inspection/guide.md) | Inspects Blender characters, rigs, poses, animation retargeting, ground contact, facing direction, or model-vs-motion alignment where screenshots alone are not enough. |
| compose-multiplatform-patterns | [compose-multiplatform-patterns/guide.md](compose-multiplatform-patterns/guide.md) | Compose Multiplatform and Jetpack Compose patterns for KMP projects — state management, navigation, theming, performance, and platform-specific UI. Use when building… |
| dart-flutter-patterns | [dart-flutter-patterns/guide.md](dart-flutter-patterns/guide.md) | Production-ready Dart and Flutter patterns covering null safety, immutable state with Freezed, async composition, widget architecture, state management (BLoC, Riverpod,… |
| design-system | [design-system/guide.md](design-system/guide.md) | Generate a design system from an existing codebase or audit one for visual consistency: extract tokens (colors, typography, spacing, shadows) into design-tokens.json… |
| flutter-dart-code-review | [flutter-dart-code-review/guide.md](flutter-dart-code-review/guide.md) | Library-agnostic Flutter/Dart code review checklist covering widget best practices, state management patterns (BLoC, Riverpod, Provider, GetX, MobX, Signals), Dart… |
| foundation-models-on-device | [foundation-models-on-device/guide.md](foundation-models-on-device/guide.md) | Apple FoundationModels framework for on-device LLM — text generation, guided generation with @Generable, tool calling, and snapshot streaming in iOS 26+. Use when… |
| frontend-a11y | [frontend-a11y/guide.md](frontend-a11y/guide.md) | Accessibility patterns for React and Next.js — semantic HTML, ARIA attributes, form labeling, keyboard navigation, focus management, and screen reader support. Use when… |
| frontend-design-direction | [frontend-design-direction/guide.md](frontend-design-direction/guide.md) | Set an ECC-specific frontend design direction for production UI work. Use when building or improving websites, dashboards, applications, components, landing pages,… |
| frontend-patterns | [frontend-patterns/guide.md](frontend-patterns/guide.md) | Frontend development patterns for React, Next.js, state management, performance optimization, and UI best practices. Use when building or reviewing React or Next.js… |
| frontend-slides | [frontend-slides/guide.md](frontend-slides/guide.md) | Create stunning, animation-rich HTML presentations from scratch or by converting PowerPoint files. Use when the user wants to build a presentation, convert a PPT/PPTX… |
| godot-patterns | [godot-patterns/guide.md](godot-patterns/guide.md) | Idiomatic Godot 4 GDScript patterns - static typing, scene and node design, signals, resources, autoloads, input, and lifecycle safety. Use when writing or reviewing… |
| godot-testing | [godot-testing/guide.md](godot-testing/guide.md) | Testing Godot 4 GDScript projects - a zero-dependency headless check scene, gdUnit4 and GUT suites, scene-runner tests, signal assertions, and CI commands. Use when… |
| ios-icon-gen | [ios-icon-gen/guide.md](ios-icon-gen/guide.md) | Generate iOS app icons as PNG imagesets for Xcode asset catalogs from SF Symbols (5000+ Apple-native) or Iconify API (275k+ open source icons from 200+ collections).… |
| liquid-glass-design | [liquid-glass-design/guide.md](liquid-glass-design/guide.md) | iOS 26 Liquid Glass design system — dynamic glass material with blur, reflection, and interactive morphing for SwiftUI, UIKit, and WidgetKit. Use when building iOS 26… |
| make-interfaces-feel-better | [make-interfaces-feel-better/guide.md](make-interfaces-feel-better/guide.md) | Apply concrete design-engineering details that make interfaces feel polished. Use when reviewing or improving UI spacing, typography, borders, shadows, motion, hit… |
| motion-advanced | [motion-advanced/guide.md](motion-advanced/guide.md) | Advanced motion patterns for React / Next.js — drag & drop, gestures, text animations, SVG path drawing, custom hooks, imperative sequences (useAnimate), loaders, and… |
| motion-foundations | [motion-foundations/guide.md](motion-foundations/guide.md) | Motion tokens, spring presets, performance rules, device adaptation, accessibility enforcement, and SSR safety for React / Next.js using motion/react. Foundation layer… |
| motion-patterns | [motion-patterns/guide.md](motion-patterns/guide.md) | Production-ready animation patterns for React / Next.js — button, modal, toast, stagger, page transitions, exit animations, scroll, and layout — built on… |
| nextjs-turbopack | [nextjs-turbopack/guide.md](nextjs-turbopack/guide.md) | Next.js 16+ and Turbopack guidance — incremental Rust bundling, file-system caching, faster dev startup and HMR, Turbopack vs webpack tradeoffs, and the middleware.ts… |
| nuxt4-patterns | [nuxt4-patterns/guide.md](nuxt4-patterns/guide.md) | Nuxt 4 app patterns for hydration safety, performance, route rules, lazy loading, and SSR-safe data fetching with useFetch and useAsyncData. Use when building or… |
| react-native-patterns | [react-native-patterns/guide.md](react-native-patterns/guide.md) | React Native and Expo app patterns — Expo Router navigation, state separation (server/client/route/form), TanStack Query data fetching with Zod, performant lists,… |
| react-patterns | [react-patterns/guide.md](react-patterns/guide.md) | React 18/19 patterns including hooks discipline, server/client component boundaries, Suspense + error boundaries, form actions, data fetching, state management decision… |
| react-performance | [react-performance/guide.md](react-performance/guide.md) | React and Next.js performance optimization patterns adapted from Vercel Engineering's React Best Practices (https://github.com/vercel-labs/agent-skills). Organizes 70+… |
| react-testing | [react-testing/guide.md](react-testing/guide.md) | React component testing with React Testing Library, Vitest/Jest, MSW for network mocking, accessibility assertions with axe, and the decision boundary between component… |
| swift-actor-persistence | [swift-actor-persistence/guide.md](swift-actor-persistence/guide.md) | Thread-safe data persistence in Swift using actors — in-memory cache with file-backed storage, eliminating data races by design. Use when persisting data in Swift and a… |
| swift-concurrency-6-2 | [swift-concurrency-6-2/guide.md](swift-concurrency-6-2/guide.md) | Swift 6.2 Approachable Concurrency — single-threaded by default, @concurrent for explicit background offloading, isolated conformances for main actor types. Use when… |
| swift-protocol-di-testing | [swift-protocol-di-testing/guide.md](swift-protocol-di-testing/guide.md) | Protocol-based dependency injection for testable Swift code — mock file system, network, and external APIs using focused protocols and Swift Testing. Use when Swift… |
| swiftui-patterns | [swiftui-patterns/guide.md](swiftui-patterns/guide.md) | SwiftUI architecture patterns, state management with @Observable, view composition, navigation, performance optimization, and modern iOS/macOS UI best practices. Use… |
| ui-to-vue | [ui-to-vue/guide.md](ui-to-vue/guide.md) | Use when the user has UI screenshots or design exports that need batch conversion into Vue 3 components, especially with Vant, Element Plus, or Ant Design Vue. |
| vite-patterns | [vite-patterns/guide.md](vite-patterns/guide.md) | Vite build tool patterns including config, plugins, HMR, env variables, proxy setup, SSR, library mode, dependency pre-bundling, and build optimization. Activate when… |
| vue-patterns | [vue-patterns/guide.md](vue-patterns/guide.md) | Vue.js 3 Composition API patterns, component architecture, reactivity best practices, Pinia state management, Vue Router navigation, and Nuxt SSR patterns. Activates… |
| windows-desktop-e2e | [windows-desktop-e2e/guide.md](windows-desktop-e2e/guide.md) | E2E testing for Windows native desktop apps (WPF, WinForms, Win32/MFC, Qt) using pywinauto and Windows UI Automation. Use when writing E2E tests for a Windows native… |

### Правила по език и рамка (9)

| Справка | Файл | За какво |
|---|---|---|
| rules-angular | [rules-angular.md](rules-angular.md) | angular: coding-style, hooks, patterns, security, testing |
| rules-arkts | [rules-arkts.md](rules-arkts.md) | arkts: coding-style, hooks, patterns, security, testing |
| rules-dart | [rules-dart.md](rules-dart.md) | dart: coding-style, hooks, patterns, security, testing |
| rules-nuxt | [rules-nuxt.md](rules-nuxt.md) | nuxt: coding-style, hooks, patterns, security, testing |
| rules-react | [rules-react.md](rules-react.md) | react: coding-style, hooks, patterns, security, testing |
| rules-react-native | [rules-react-native.md](rules-react-native.md) | react-native: accessibility, coding-style, hooks, patterns, performance, production-readiness, security, testing |
| rules-swift | [rules-swift.md](rules-swift.md) | swift: coding-style, hooks, patterns, security, testing |
| rules-vue | [rules-vue.md](rules-vue.md) | vue: coding-style, hooks, patterns, security, testing |
| rules-web | [rules-web.md](rules-web.md) | web: coding-style, design-quality, hooks, patterns, performance, security, testing |

## Бази данни, DevOps, git и мрежи

### Агенти (ревю и оправяне) (8)

| Справка | Файл | За какво |
|---|---|---|
| agent-database-reviewer | [agent-database-reviewer.md](agent-database-reviewer.md) | PostgreSQL database specialist for query optimization, schema design, security, and performance. Use PROACTIVELY when writing SQL, creating migrations, designing… |
| agent-homelab-architect | [agent-homelab-architect.md](agent-homelab-architect.md) | Designs home and small-lab network plans from hardware inventory, goals, and operator experience level, with safe staged changes and rollback guidance. |
| agent-network-architect | [agent-network-architect.md](agent-network-architect.md) | Designs enterprise or multi-site network architecture from requirements, using existing network skills for focused routing, validation, automation, and troubleshooting… |
| agent-network-config-reviewer | [agent-network-config-reviewer.md](agent-network-config-reviewer.md) | Reviews router and switch configurations for security, correctness, stale references, risky change-window commands, and missing operational guardrails. |
| agent-network-troubleshooter | [agent-network-troubleshooter.md](agent-network-troubleshooter.md) | Diagnoses network connectivity, routing, DNS, interface, and policy symptoms with a read-only OSI-layer workflow and evidence-backed root cause summary. |
| agent-opensource-forker | [agent-opensource-forker.md](agent-opensource-forker.md) | Fork any project for open-sourcing. Copies files, strips secrets and credentials (20+ patterns), replaces internal references with placeholders, generates .env.example,… |
| agent-opensource-packager | [agent-opensource-packager.md](agent-opensource-packager.md) | Generate complete open-source packaging for a sanitized project. Produces CLAUDE.md, setup.sh, README.md, LICENSE, CONTRIBUTING.md, and GitHub issue templates. Makes… |
| agent-opensource-sanitizer | [agent-opensource-sanitizer.md](agent-opensource-sanitizer.md) | Verify an open-source fork is fully sanitized before release. Scans for leaked secrets, PII, internal references, and dangerous files using 20+ regex patterns.… |

### Команди (работни потоци) (1)

| Справка | Файл | За какво |
|---|---|---|
| cmd-pm2 | [cmd-pm2.md](cmd-pm2.md) | Analyze a project and generate PM2 service commands for detected frontend, backend, or database services. |

### Умения (33)

| Справка | Файл | За какво |
|---|---|---|
| api-connector-builder | [api-connector-builder/guide.md](api-connector-builder/guide.md) | Build a new API connector or provider by matching the target repo's existing integration pattern exactly. Use when adding one more integration without inventing a… |
| canary-watch | [canary-watch/guide.md](canary-watch/guide.md) | Monitors and verifies deployed URLs after releases by checking HTTP endpoints, SSE streams, static assets, console errors, and performance regressions after deploys,… |
| cisco-ios-patterns | [cisco-ios-patterns/guide.md](cisco-ios-patterns/guide.md) | Cisco IOS and IOS-XE review patterns for show commands, config hierarchy, wildcard masks, ACL placement, interface hygiene, and safe change-window verification. Use… |
| clickhouse-io | [clickhouse-io/guide.md](clickhouse-io/guide.md) | ClickHouse database patterns, query optimization, analytics, and data engineering best practices for high-performance analytical workloads. Use when writing ClickHouse… |
| dashboard-builder | [dashboard-builder/guide.md](dashboard-builder/guide.md) | Build monitoring dashboards that answer real operator questions for Grafana, SigNoz, and similar platforms. Use when turning metrics into a working dashboard instead of… |
| data-throughput-accelerator | [data-throughput-accelerator/guide.md](data-throughput-accelerator/guide.md) | Diagnose and accelerate large data movement — ingestion, backfill, export, ETL, warehouse loading, manifest catch-up, and table synchronization — by isolating the true… |
| database-migrations | [database-migrations/guide.md](database-migrations/guide.md) | Safe, reversible database migration patterns: forward-only production changes, expand-contract zero-downtime renames, concurrent indexes, batched backfills, and… |
| deployment-patterns | [deployment-patterns/guide.md](deployment-patterns/guide.md) | Deployment workflows, CI/CD pipeline patterns, Docker containerization, health checks, rollback strategies, and production readiness checklists for web applications.… |
| docker-patterns | [docker-patterns/guide.md](docker-patterns/guide.md) | Docker and Docker Compose patterns for local development, hardened CLI installer harnesses, container security, networking, volumes, and multi-service orchestration.… |
| flox-environments | [flox-environments/guide.md](flox-environments/guide.md) | Create reproducible, cross-platform (macOS/Linux) development environments with Flox, a declarative Nix-based environment manager. Use when setting up project… |
| generating-python-installer | [generating-python-installer/guide.md](generating-python-installer/guide.md) | Commercial-grade Python installer expert for Windows: Nuitka extreme compilation, dist slimming, DLL footprint analysis, and Inno Setup packaging to ship the smallest,… |
| git-workflow | [git-workflow/guide.md](git-workflow/guide.md) | Git workflow patterns including branching strategies, commit conventions, keeping history clean and readable, tidying local commits before merging, merge vs rebase,… |
| github-ops | [github-ops/guide.md](github-ops/guide.md) | GitHub repository operations, automation, and management. Issue triage, PR management, CI/CD operations, release management, and security monitoring using the gh CLI.… |
| homelab-network-readiness | [homelab-network-readiness/guide.md](homelab-network-readiness/guide.md) | Readiness checklist for homelab VLAN segmentation, local DNS filtering (Pi-hole, AdGuard Home), and WireGuard-style remote access. Use when planning or reviewing home… |
| homelab-network-setup | [homelab-network-setup/guide.md](homelab-network-setup/guide.md) | Practical home and homelab network planning for gateways, switches, access points, IP ranges, DHCP reservations, DNS, cabling, and common beginner mistakes. Use when… |
| homelab-pihole-dns | [homelab-pihole-dns/guide.md](homelab-pihole-dns/guide.md) | Pi-hole installation, blocklist management, DNS-over-HTTPS setup, DHCP integration, local DNS records, and troubleshooting broken DNS resolution on a home network. Use… |
| homelab-vlan-segmentation | [homelab-vlan-segmentation/guide.md](homelab-vlan-segmentation/guide.md) | Segmenting home networks into VLANs for IoT, guest, trusted, and server traffic using UniFi, pfSense/OPNsense, and MikroTik — including switch trunk config, firewall… |
| homelab-wireguard-vpn | [homelab-wireguard-vpn/guide.md](homelab-wireguard-vpn/guide.md) | WireGuard VPN server setup, peer configuration, key generation, split tunneling vs full tunnel routing, and remote access to a home network from mobile and laptop… |
| jira-integration | [jira-integration/guide.md](jira-integration/guide.md) | Retrieves Jira tickets, analyzes requirements, updates ticket status, adds comments, or transitions issues via MCP or direct REST API patterns. |
| kubernetes-patterns | [kubernetes-patterns/guide.md](kubernetes-patterns/guide.md) | Kubernetes workload patterns, resource management, RBAC, probes, autoscaling, ConfigMap/Secret handling, and kubectl debugging for production-grade deployments. Use… |
| latency-critical-systems | [latency-critical-systems/guide.md](latency-critical-systems/guide.md) | Optimize and verify latency-sensitive systems — realtime dashboards, market data feeds, streaming agents, execution gateways, queues, and caches — by tracking… |
| mysql-patterns | [mysql-patterns/guide.md](mysql-patterns/guide.md) | MySQL and MariaDB schema, query, indexing, transaction, replication, and connection-pool patterns for production backends. Use when designing MySQL or MariaDB schemas… |
| netmiko-ssh-automation | [netmiko-ssh-automation/guide.md](netmiko-ssh-automation/guide.md) | Safe Python Netmiko patterns for read-only collection, bounded batch SSH, TextFSM parsing, guarded config changes, timeouts, and network automation error handling. Use… |
| network-bgp-diagnostics | [network-bgp-diagnostics/guide.md](network-bgp-diagnostics/guide.md) | Diagnostics-only BGP troubleshooting patterns for neighbor state, route exchange, prefix policy, AS path inspection, and safe evidence collection. Use when a BGP… |
| network-config-validation | [network-config-validation/guide.md](network-config-validation/guide.md) | Pre-deployment checks for router and switch configuration, including dangerous commands, duplicate addresses, subnet overlaps, stale references, management-plane risk,… |
| network-interface-health | [network-interface-health/guide.md](network-interface-health/guide.md) | Diagnose interface errors, drops, CRCs, duplex mismatches, flapping, speed negotiation issues, and counter trends on routers, switches, and Linux hosts. Use when an… |
| opensource-pipeline | [opensource-pipeline/guide.md](opensource-pipeline/guide.md) | Open-source pipeline: fork, sanitize, and package private projects for safe public release. Chains 3 agents (forker, sanitizer, packager). Triggers: '/opensource',… |
| postgres-patterns | [postgres-patterns/guide.md](postgres-patterns/guide.md) | PostgreSQL database patterns for query optimization, schema design, indexing, and security. Based on Supabase best practices. Use when designing PostgreSQL schemas,… |
| prisma-patterns | [prisma-patterns/guide.md](prisma-patterns/guide.md) | Prisma ORM patterns for TypeScript backends — schema design, query optimization, transactions, pagination, and critical traps like updateMany returning count not… |
| redis-patterns | [redis-patterns/guide.md](redis-patterns/guide.md) | Redis data structure patterns, caching strategies, distributed locks, rate limiting, pub/sub, and connection management for production applications. Use when adding… |
| terminal-ops | [terminal-ops/guide.md](terminal-ops/guide.md) | Evidence-first repo execution workflow for ECC. Use when the user wants a command run, a repo checked, a CI failure debugged, or a narrow fix pushed with exact proof of… |
| terraform-patterns | [terraform-patterns/guide.md](terraform-patterns/guide.md) | Terraform and OpenTofu infrastructure-as-code patterns for project layout, remote state, modules, variables, secrets, safe plan/apply workflows, and CI. Use when… |
| uncloud | [uncloud/guide.md](uncloud/guide.md) | Use when managing an Uncloud cluster — deploying services, configuring Caddy ingress, adding static proxy routes for non-cluster devices, publishing ports, scaling,… |
