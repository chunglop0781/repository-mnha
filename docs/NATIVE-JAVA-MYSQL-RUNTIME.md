# Native Java/JVM and MySQL runtime

This repository now contains an **optional native runner path** in addition to the browser-side teaching compilers.

## What is added

- `POST /java/run`: writes one `.java` source file into a temporary directory, compiles it with `javac`, and executes the resulting class on a real JVM. Request: `{ "fileName": "Main.java", "code": "...", "stdin": ["..."] }`.
- `POST /sql/run`: sends SQL to a configured MySQL Server through the `mysql` CLI. Request: `{ "sql": "SELECT 1;" }`.
- Both endpoints use the same `x-runner-key` and `x-uid` authentication headers as the existing C++ runner.
- `docker-compose.runtime.yml` starts an isolated runner container and a persistent MySQL 8.4 LTS service for local integration.

## Start locally

Create a `.env.runtime` file (do not commit it) with:

```dotenv
CPP_RUNNER_KEY=replace-with-a-long-random-secret
MYSQL_ROOT_PASSWORD=replace-with-a-strong-root-password
MYSQL_USER=mnha_runner
MYSQL_PASSWORD=replace-with-a-strong-user-password
MYSQL_DATABASE=mnha_runtime
```

Then export those variables in the shell and run:

```bash
docker compose --env-file .env.runtime -f docker-compose.runtime.yml up --build
```

The runner listens on `127.0.0.1:8080`. Example requests:

```bash
curl -X POST http://127.0.0.1:8080/java/run \
  -H 'content-type: application/json' -H 'x-runner-key: YOUR_KEY' -H 'x-uid: local-user' \
  -d '{"fileName":"Main.java","code":"public class Main { public static void main(String[] a) { System.out.println(\"Hello JVM\"); } }"}'

curl -X POST http://127.0.0.1:8080/sql/run \
  -H 'content-type: application/json' -H 'x-runner-key: YOUR_KEY' -H 'x-uid: local-user' \
  -d '{"sql":"SELECT VERSION();"}'
```

## Compatibility boundaries (important)

- The container currently installs Debian Bookworm's OpenJDK 21 package. It is a real JVM, but it is **not Java 27** and does not provide every Java 27 JDK API. Move the image to a verified JDK 27 distribution when available for the target architecture before claiming Java 27 support.
- The bundled MySQL service is MySQL 8.4 LTS. It is a real MySQL Server with native transaction/ACID behavior, but it is **not MySQL 9.7 or 26.10**. Change the image tag only after confirming that the requested official image exists and its behavior is tested.
- The Java endpoint accepts a single source file and does not yet support multi-file projects, Maven/Gradle dependency resolution, modules, interactive stdin, or every JVM launch option.
- SQL runs against the configured shared database. It supports real server SQL and transactions, but callers share the database unless the deployment provisions per-user schemas/databases. Use a dedicated least-privilege account; do not use root.
- The runner is not a complete hostile-code sandbox. It runs as non-root in a container with resource limits and dropped capabilities, but production deployments still need stronger isolation (for example gVisor/nsjail), request quotas, network egress policy, and per-user database isolation.
- These endpoints are backend capabilities. The existing browser UI has not yet been wired to call them; until that integration is implemented, browser Java/SQL continues using its existing browser-side engines.

Do not describe the project as fully compatible with all Java or MySQL cases based on these endpoints alone.


## Independent browser-side JavaScript engines

The browser editor also loads `public/js/engines/{java,sql,index}.js`. These are separate MNHA JavaScript engine adapters exposed through `window.MNHAEngines`; they call the existing Java-to-JavaScript compiler/runtime and custom SQL parser/evaluator. They do not call the native runner and do not provide a real JVM, `javac`, MySQL Server, or InnoDB ACID. See `docs/INDEPENDENT-JS-ENGINES.md` for API and boundaries.
