# Engineering Rules

Status: Proposed

## 1. General principles

- Prefer simple explicit modules over speculative frameworks.
- Keep domain logic pure and independently testable.
- Use composition for entities and behaviors.
- Depend on interfaces at system boundaries; do not wrap every internal function in an interface.
- Validate external/content data at entry points.
- Make invalid states difficult to construct.
- Optimize from measurements, while designing for culling and streaming from the start.

## 2. Source rules

- TypeScript strict mode is required when implementation starts.
- Avoid untyped `any`; quarantine unavoidable unsafe input at adapters.
- Domain IDs use branded/string types rather than interchangeable raw strings where practical.
- Functions should expose side effects in their names and signatures.
- Browser globals, storage, clocks, random number generation, and network access enter through adapters.
- Renderer types do not cross into domain, simulation, or source content contracts.
- Public package APIs are intentional and small; internal files are not imported across package boundaries.

## 3. Data compatibility

- Every persisted or authored root document has an integer `schemaVersion`.
- Loaders reject future versions and migrate supported older versions explicitly.
- Released stable IDs are not renamed without a migration/alias plan.
- Generated files state their generator and are never hand-edited.
- Numeric units are included in type/field names or documented by schema.

## 4. Dependency and toolchain policy

- Introduce the latest stable release available at implementation time; beta, release-candidate, canary, nightly, and `latest`-range dependencies are forbidden in production.
- Use the latest active-LTS Node.js release, not the newest Current release.
- Record exact resolved JavaScript dependencies in the committed pnpm lockfile.
- Pin the package-manager version in the root `packageManager` field and CI environment.
- Use bounded manifest ranges according to ecosystem convention, while the lockfile remains authoritative for reproducible builds.
- Automated update tooling may propose upgrades, but tests, content validation, visual checks, and the dense performance fixture must pass before merge.
- Patch and minor updates can use the normal dependency-update process. Major updates require a compatibility review and migration notes.
- Toolchain version numbers in documentation are a dated snapshot; manifests, lockfiles, and runtime version files become authoritative once scaffolding exists.

## 5. Testing strategy

| Level | Main responsibility |
|---|---|
| Unit | Projection math, coordinates, schedules, sorting, invariants |
| Contract | JSON schema and semantic content validation |
| Integration | Chunk lifecycle, asset loading, simulation/render adapters |
| Visual | Known scene screenshots at fixed camera/time/seed |
| Performance | Dense representative block and traversal/memory scenario |
| End-to-end | Load, navigate, inspect, deep-link, recover from errors |

Tests use fixed clocks and random seeds. Performance baselines must name the device/browser tier and scene fixture.

## 6. Error handling

- Content author errors include file path, entity/asset ID, field, and corrective message.
- Runtime loading errors distinguish retryable network failures from invalid content.
- A failed optional chunk should show a recoverable boundary/debug state, not crash the whole app.
- Errors are not swallowed to keep animation running.

## 7. Performance rules

- No per-frame scanning of the entire city.
- No avoidable object allocation in hot render/simulation loops.
- Spatial queries operate on indexed loaded regions.
- Chunk and bundle lifecycle must be observable in debug tooling.
- New high-volume entity types require a representative performance fixture.
- Memory is measured after a traversal and unload cycle, not only at startup.

## 8. Accessibility and input

- All UI controls are keyboard reachable and have readable names.
- Essential information is available outside color alone.
- Respect reduced-motion settings for camera/effect transitions.
- Canvas inspection has an accessible DOM representation for selected items.
- Input actions map through commands so mouse, keyboard, and future touch controls share behavior.

## 9. Security and privacy

- Treat loaded content and URL parameters as untrusted input.
- Do not render unsanitized content strings as HTML.
- Store the minimum visitor data needed; local preferences should remain local by default.
- Analytics, if introduced, requires a separate privacy decision and must not be hidden in the world runtime.

## 10. Change process

A short architecture decision record is required for changes to projection, coordinate units, chunk ownership, global render layers, source file formats, renderer choice, or persistence model.

- Commit messages follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) using the form `<type>[optional scope]: <description>`.
- Do not add `Co-authored-by` or other co-author trailers to project commits.
- While the project has one developer, milestone commits are made directly on `main`; additional branches are introduced only if the workflow later requires them.
- Keep commits focused on one coherent change and commit completed architectural milestones before starting the next layer.

Pull requests that change a schema include:

- Schema update
- Valid and invalid fixtures
- Loader/validator changes
- Migration or compatibility statement
- Documentation update

## 11. Definition of done

A feature is done when behavior, tests, content validation, failure handling, and relevant documentation agree. A visual feature also needs representative performance and accessibility review.
