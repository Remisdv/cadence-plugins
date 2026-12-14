/**
 * Générateur du catalogue de technos du canvas d'architecture.
 *
 * Lit les logos dans `simple-icons` (CC0) et `devicon` (MIT), installés en devDependencies,
 * les minifie et écrit `src/technos/logos.generated.ts` (fichier commité).
 *
 * Lancement : `pnpm --dir plugins/gestion-projet/ui gen:technos`
 *
 * Source de logo (3e élément de chaque entrée) :
 * - `"si"` / `"si:<slug>"` : simple-icons (monochrome, peint avec la couleur de marque) ;
 * - `"dev"` / `"dev:<nom>"` / `"dev:<nom>:<variante>"` : devicon (variante `original`, puis
 *   `plain` si trop lourde) ;
 * - `""` : aucun logo (l'UI affiche une pastille à initiales) ; la couleur vient alors de
 *   l'éventuel 5e élément.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";

type TechnoCategory =
  | "front"
  | "back"
  | "langage"
  | "mobile"
  | "database"
  | "data"
  | "ia"
  | "messaging"
  | "cloud"
  | "conteneurs"
  | "devops"
  | "observabilite"
  | "tests"
  | "securite"
  | "reseau"
  | "cms"
  | "services"
  | "api"
  | "outils";

/** [id, nom, source du logo, alias de recherche, couleur imposée] */
type Entry = [id: string, name: string, logo: string, aliases?: string[], color?: string];

const CATALOG: Record<TechnoCategory, Entry[]> = {
  front: [
    ["angular", "Angular", "si", ["ng"]],
    ["react", "React", "si", ["reactjs"]],
    ["vue", "Vue.js", "si:vuedotjs", ["vuejs"]],
    ["svelte", "Svelte", "si"],
    ["sveltekit", "SvelteKit", "si:svelte"],
    ["solid", "SolidJS", "si:solid", ["solidjs"]],
    ["nextjs", "Next.js", "si:nextdotjs", ["next"]],
    ["nuxt", "Nuxt", "si", ["nuxtjs"]],
    ["astro", "Astro", "si"],
    ["remix", "Remix", "si"],
    ["react-router", "React Router", "si:reactrouter"],
    ["qwik", "Qwik", "si"],
    ["preact", "Preact", "si"],
    ["lit", "Lit", "si"],
    ["ember", "Ember.js", "si:emberdotjs"],
    ["jquery", "jQuery", "si"],
    ["alpinejs", "Alpine.js", "si:alpinedotjs"],
    ["htmx", "htmx", "si"],
    ["gatsby", "Gatsby", "si"],
    ["hugo", "Hugo", "si"],
    ["docusaurus", "Docusaurus", "si"],
    ["vitepress", "VitePress", "si:vitepress"],
    ["html5", "HTML5", "si", ["html"]],
    ["css", "CSS", "si", ["css3"]],
    ["sass", "Sass", "si", ["scss"]],
    ["less", "Less", "si"],
    ["postcss", "PostCSS", "si"],
    ["tailwindcss", "Tailwind CSS", "si", ["tailwind"]],
    ["bootstrap", "Bootstrap", "si"],
    ["mui", "MUI", "si", ["material-ui", "material ui"]],
    ["angular-material", "Angular Material", "dev:angularmaterial"],
    ["vuetify", "Vuetify", "si"],
    ["quasar", "Quasar", "si"],
    ["primeng", "PrimeNG", "dev"],
    ["chakra-ui", "Chakra UI", "si:chakraui"],
    ["shadcn-ui", "shadcn/ui", "si:shadcnui", ["shadcn"]],
    ["ant-design", "Ant Design", "si:antdesign", ["antd"]],
    ["radix-ui", "Radix UI", "si:radixui"],
    ["styled-components", "styled-components", "si:styledcomponents"],
    ["framer-motion", "Motion", "si:framer", ["framer motion"]],
    ["redux", "Redux", "si"],
    ["mobx", "MobX", "si"],
    ["ngrx", "NgRx", "si"],
    ["rxjs", "RxJS", "si:reactivex", ["reactivex"]],
    ["tanstack-query", "TanStack Query", "si:reactquery", ["react query", "tanstack"]],
    ["threejs", "Three.js", "si:threedotjs"],
    ["d3", "D3.js", "si:d3", ["d3js"]],
    ["chartjs", "Chart.js", "si:chartdotjs"],
    ["echarts", "Apache ECharts", "si:apacheecharts"],
    ["storybook", "Storybook", "si"],
    ["webpack", "webpack", "si"],
    ["vite", "Vite", "si", ["vitejs"]],
    ["rollup", "Rollup", "si:rollupdotjs"],
    ["esbuild", "esbuild", "si"],
    ["babel", "Babel", "si"],
    ["webassembly", "WebAssembly", "si", ["wasm"]],
    ["pwa", "PWA", "si", ["progressive web app"]],
    ["blazor", "Blazor", "si:blazor"],
    ["thymeleaf", "Thymeleaf", "si"],
  ],
  back: [
    ["nodejs", "Node.js", "si:nodedotjs", ["node"]],
    ["deno", "Deno", "si"],
    ["bun", "Bun", "si"],
    ["express", "Express", "si", ["expressjs"]],
    ["nestjs", "NestJS", "si", ["nest"]],
    ["fastify", "Fastify", "si"],
    ["koa", "Koa", "si"],
    ["hono", "Hono", "si"],
    ["adonisjs", "AdonisJS", "si"],
    ["spring", "Spring", "si"],
    ["spring-boot", "Spring Boot", "si:springboot"],
    ["quarkus", "Quarkus", "si"],
    ["micronaut", "Micronaut", "", [], "#1a1a1a"],
    ["jakarta-ee", "Jakarta EE", "", ["java ee", "j2ee"], "#f7941e"],
    ["vertx", "Vert.x", "si:eclipsevertdotx"],
    ["hibernate", "Hibernate", "si", ["jpa"]],
    ["tomcat", "Apache Tomcat", "si:apachetomcat"],
    ["django", "Django", "si"],
    ["django-rest", "Django REST framework", "si:django", ["drf"]],
    ["flask", "Flask", "si"],
    ["fastapi", "FastAPI", "si"],
    ["sqlalchemy", "SQLAlchemy", "si"],
    ["celery", "Celery", "si"],
    ["gunicorn", "Gunicorn", "si"],
    ["laravel", "Laravel", "si"],
    ["symfony", "Symfony", "si"],
    ["doctrine", "Doctrine", "dev"],
    ["rails", "Ruby on Rails", "si:rubyonrails", ["ror"]],
    ["dotnet", ".NET", "si", ["dotnet core", "net core"]],
    ["aspnet-core", "ASP.NET Core", "dev:dotnetcore", ["asp.net", "aspnet"]],
    ["entity-framework", "Entity Framework Core", "dev:entityframeworkcore", ["ef core"]],
    ["gin", "Gin", "si"],
    ["fiber", "Fiber", "dev:fiber", ["gofiber"]],
    ["echo-go", "Echo", "si:go", ["labstack echo"]],
    ["phoenix", "Phoenix", "si:phoenixframework"],
    ["actix", "Actix Web", "si:actix"],
    ["axum", "Axum", "si:rust"],
    ["ktor", "Ktor", "si"],
    ["prisma", "Prisma", "si"],
    ["typeorm", "TypeORM", "si"],
    ["sequelize", "Sequelize", "si"],
    ["drizzle", "Drizzle ORM", "si:drizzle"],
    ["mongoose", "Mongoose", "si"],
    ["socketio", "Socket.IO", "si:socketdotio"],
  ],
  langage: [
    ["typescript", "TypeScript", "si", ["ts"]],
    ["javascript", "JavaScript", "si", ["js", "ecmascript"]],
    ["java", "Java", "dev", ["jdk", "openjdk"]],
    ["kotlin", "Kotlin", "si"],
    ["python", "Python", "si", ["py"]],
    ["go", "Go", "si", ["golang"]],
    ["rust", "Rust", "si"],
    ["csharp", "C#", "dev", ["c sharp", "cs"]],
    ["cplusplus", "C++", "si", ["cpp"]],
    ["c", "C", "si"],
    ["php", "PHP", "si"],
    ["ruby", "Ruby", "si"],
    ["elixir", "Elixir", "si"],
    ["erlang", "Erlang", "si"],
    ["scala", "Scala", "si"],
    ["dart", "Dart", "si"],
    ["swift", "Swift", "si"],
    ["objective-c", "Objective-C", "dev:objectivec", ["objc"]],
    ["r", "R", "si"],
    ["julia", "Julia", "si"],
    ["haskell", "Haskell", "si"],
    ["clojure", "Clojure", "si"],
    ["fsharp", "F#", "dev", ["f sharp"]],
    ["groovy", "Groovy", "si:apachegroovy"],
    ["lua", "Lua", "si"],
    ["perl", "Perl", "si"],
    ["zig", "Zig", "si"],
    ["gleam", "Gleam", "si"],
    ["bash", "Bash", "si:gnubash", ["shell", "sh"]],
    ["powershell", "PowerShell", "dev", ["pwsh"]],
    ["sql", "SQL", "dev:azuresqldatabase"],
    ["visual-basic", "Visual Basic", "dev:visualbasic", ["vb.net", "vba"]],
    ["cobol", "COBOL", "dev"],
    ["matlab", "MATLAB", "dev"],
    ["solidity", "Solidity", "si"],
    ["delphi", "Delphi", "dev", ["pascal"]],
  ],
  mobile: [
    ["flutter", "Flutter", "si"],
    ["react-native", "React Native", "dev:reactnative", ["rn"]],
    ["expo", "Expo", "si"],
    ["ionic", "Ionic", "si"],
    ["capacitor", "Capacitor", "si"],
    ["cordova", "Apache Cordova", "si:apachecordova", ["phonegap"]],
    ["nativescript", "NativeScript", "si"],
    ["kotlin-multiplatform", "Kotlin Multiplatform", "si:kotlin", ["kmp", "kmm"]],
    ["jetpack-compose", "Jetpack Compose", "si:jetpackcompose"],
    ["swiftui", "SwiftUI", "si:swift"],
    ["android", "Android", "si"],
    ["ios", "iOS", "si"],
    ["xamarin", "Xamarin", "dev"],
    ["dotnet-maui", ".NET MAUI", "si:dotnet", ["maui"]],
    ["tauri", "Tauri", "si"],
    ["electron", "Electron", "si"],
    ["qt", "Qt", "si"],
    ["wpf", "WPF", "si:dotnet", ["winforms", "winui"]],
    ["unity", "Unity", "si"],
    ["macos", "macOS", "si"],
    ["windows", "Windows", "dev:windows11"],
    ["linux", "Linux", "si"],
  ],
  database: [
    ["postgresql", "PostgreSQL", "si", ["postgres", "pg"]],
    ["mysql", "MySQL", "si"],
    ["mariadb", "MariaDB", "si"],
    ["sql-server", "SQL Server", "dev:microsoftsqlserver", ["mssql", "microsoft sql server"]],
    ["oracle-db", "Oracle Database", "dev:oracle", ["oracle"]],
    ["sqlite", "SQLite", "si"],
    ["mongodb", "MongoDB", "si", ["mongo"]],
    ["redis", "Redis", "si"],
    ["memcached", "Memcached", "dev"],
    ["cassandra", "Apache Cassandra", "si:apachecassandra"],
    ["scylladb", "ScyllaDB", "si"],
    ["couchdb", "Apache CouchDB", "si:apachecouchdb"],
    ["couchbase", "Couchbase", "si"],
    ["neo4j", "Neo4j", "si"],
    ["elasticsearch", "Elasticsearch", "si"],
    ["opensearch", "OpenSearch", "si"],
    ["solr", "Apache Solr", "si:apachesolr"],
    ["meilisearch", "Meilisearch", "si"],
    ["dynamodb", "Amazon DynamoDB", "dev:dynamodb", ["dynamo"]],
    ["cosmosdb", "Azure Cosmos DB", "dev:cosmosdb", ["cosmos"]],
    ["firestore", "Cloud Firestore", "si:firebase"],
    ["firebase", "Firebase", "si"],
    ["supabase", "Supabase", "si"],
    ["planetscale", "PlanetScale", "si"],
    ["neon", "Neon", "si"],
    ["cockroachdb", "CockroachDB", "si:cockroachlabs"],
    ["yugabytedb", "YugabyteDB", "dev"],
    ["tidb", "TiDB", "si:tidb"],
    ["influxdb", "InfluxDB", "si"],
    ["timescaledb", "TimescaleDB", "si:timescale"],
    ["hbase", "Apache HBase", "si:apachehbase"],
    ["bigtable", "Google Bigtable", "si:googlebigtable"],
    ["spanner", "Cloud Spanner", "si:googlecloudspanner"],
    ["surrealdb", "SurrealDB", "si"],
    ["pocketbase", "PocketBase", "si"],
    ["realm", "Realm", "dev"],
    ["sap-hana", "SAP HANA", "si:sap"],
    ["h2", "H2 Database", "si:h2database", ["h2db"]],
    ["appwrite", "Appwrite", "si"],
    ["pgvector", "pgvector", "si:postgresql"],
    ["qdrant", "Qdrant", "si"],
    ["milvus", "Milvus", "si"],
    ["liquibase", "Liquibase", "si"],
    ["flyway", "Flyway", "si"],
  ],
  data: [
    ["spark", "Apache Spark", "si:apachespark", ["pyspark"]],
    ["hadoop", "Apache Hadoop", "si:apachehadoop", ["hdfs"]],
    ["hive", "Apache Hive", "si:apachehive"],
    ["flink", "Apache Flink", "si:apacheflink"],
    ["nifi", "Apache NiFi", "si:apachenifi"],
    ["airflow", "Apache Airflow", "si:apacheairflow"],
    ["prefect", "Prefect", "si"],
    ["dbt", "dbt", "", ["data build tool"], "#ff694b"],
    ["airbyte", "Airbyte", "si"],
    ["snowflake", "Snowflake", "si"],
    ["databricks", "Databricks", "si"],
    ["bigquery", "BigQuery", "si:googlebigquery"],
    ["redshift", "Amazon Redshift", "dev:amazonwebservices"],
    ["athena", "Amazon Athena", "dev:amazonwebservices"],
    ["synapse", "Azure Synapse", "dev:azure"],
    ["azure-data-factory", "Azure Data Factory", "dev:azuredatafactory", ["adf"]],
    ["dataflow", "Google Dataflow", "si:googledataflow"],
    ["dataproc", "Google Dataproc", "si:googledataproc"],
    ["clickhouse", "ClickHouse", "si"],
    ["duckdb", "DuckDB", "si"],
    ["trino", "Trino", "si"],
    ["presto", "Presto", "si"],
    ["druid", "Apache Druid", "si:apachedruid"],
    ["delta-lake", "Delta Lake", "", ["delta"], "#00add4"],
    ["iceberg", "Apache Iceberg", "", [], "#4a90e2"],
    ["parquet", "Apache Parquet", "si:apacheparquet"],
    ["avro", "Apache Avro", "si:apacheavro"],
    ["arrow", "Apache Arrow", "si:apachearrow"],
    ["pandas", "pandas", "si"],
    ["polars", "Polars", "si"],
    ["numpy", "NumPy", "si"],
    ["scipy", "SciPy", "si"],
    ["dask", "Dask", "si"],
    ["ray", "Ray", "si"],
    ["jupyter", "Jupyter", "si", ["notebook", "jupyterlab"]],
    ["google-colab", "Google Colab", "si:googlecolab", ["colab"]],
    ["anaconda", "Anaconda", "si", ["conda"]],
    ["rstudio", "RStudio", "si:rstudioide"],
    ["matplotlib", "Matplotlib", "dev"],
    ["seaborn", "Seaborn", "dev"],
    ["plotly", "Plotly", "si"],
    ["streamlit", "Streamlit", "si"],
    ["power-bi", "Power BI", "", ["powerbi"], "#f2c811"],
    ["tableau", "Tableau", "", [], "#e97627"],
    ["looker", "Looker", "si"],
    ["looker-studio", "Looker Studio", "si:looker", ["data studio"]],
    ["metabase", "Metabase", "si"],
    ["superset", "Apache Superset", "si:apachesuperset"],
    ["qlik", "Qlik", "si"],
    ["excel", "Excel", "", ["xlsx"], "#217346"],
    ["google-sheets", "Google Sheets", "si:googlesheets"],
    ["talend", "Talend", "si"],
    ["dvc", "DVC", "si", ["data version control"]],
  ],
  ia: [
    ["pytorch", "PyTorch", "si"],
    ["tensorflow", "TensorFlow", "si"],
    ["keras", "Keras", "si"],
    ["scikit-learn", "scikit-learn", "si:scikitlearn", ["sklearn"]],
    ["huggingface", "Hugging Face", "si", ["hf", "transformers"]],
    ["langchain", "LangChain", "si"],
    ["langgraph", "LangGraph", "si:langgraph"],
    ["openai", "OpenAI", "", ["gpt", "chatgpt"], "#412991"],
    ["anthropic", "Anthropic", "si"],
    ["claude", "Claude", "si"],
    ["gemini", "Google Gemini", "si:googlegemini"],
    ["mistral", "Mistral AI", "si:mistralai"],
    ["llama", "Llama", "si:meta", ["meta ai"]],
    ["deepseek", "DeepSeek", "si"],
    ["ollama", "Ollama", "si"],
    ["vllm", "vLLM", "si"],
    ["lm-studio", "LM Studio", "si:lmstudio"],
    ["replicate", "Replicate", "si"],
    ["github-copilot", "GitHub Copilot", "si:githubcopilot", ["copilot"]],
    ["mlflow", "MLflow", "si"],
    ["kubeflow", "Kubeflow", "dev"],
    ["weights-biases", "Weights & Biases", "si:weightsandbiases", ["wandb"]],
    ["sagemaker", "Amazon SageMaker", "dev:amazonwebservices"],
    ["vertex-ai", "Vertex AI", "si:googlecloud"],
    ["azure-openai", "Azure OpenAI", "dev:azure"],
    ["opencv", "OpenCV", "si"],
    ["spacy", "spaCy", "si"],
    ["onnx", "ONNX", "si"],
    ["nvidia-cuda", "NVIDIA CUDA", "si:nvidia", ["cuda", "gpu"]],
    ["gradio", "Gradio", "si"],
    ["crewai", "CrewAI", "si:crewai"],
    ["mcp", "Model Context Protocol", "si:modelcontextprotocol", ["mcp"]],
    ["n8n", "n8n", "si"],
  ],
  messaging: [
    ["kafka", "Apache Kafka", "si:apachekafka"],
    ["rabbitmq", "RabbitMQ", "si", ["amqp"]],
    ["pulsar", "Apache Pulsar", "si:apachepulsar"],
    ["rocketmq", "Apache RocketMQ", "si:apacherocketmq"],
    ["nats", "NATS", "si:natsdotio"],
    ["mqtt", "MQTT", "si"],
    ["mosquitto", "Eclipse Mosquitto", "si:eclipsemosquitto"],
    ["amazon-sqs", "Amazon SQS", "dev:amazonwebservices", ["sqs"]],
    ["amazon-sns", "Amazon SNS", "dev:amazonwebservices", ["sns"]],
    ["amazon-kinesis", "Amazon Kinesis", "dev:amazonwebservices", ["kinesis"]],
    ["eventbridge", "Amazon EventBridge", "dev:amazonwebservices"],
    ["google-pubsub", "Google Pub/Sub", "si:googlepubsub", ["pubsub"]],
    ["azure-service-bus", "Azure Service Bus", "dev:azure"],
    ["temporal", "Temporal", "si"],
    ["pusher", "Pusher", "si"],
    ["websocket", "WebSocket", "", ["ws"], "#010101"],
    ["signalr", "SignalR", "si:dotnet"],
  ],
  cloud: [
    ["aws", "AWS", "dev:amazonwebservices", ["amazon web services"]],
    ["amazon-s3", "Amazon S3", "dev:amazonwebservices", ["s3"]],
    ["aws-lambda", "AWS Lambda", "dev:amazonwebservices", ["lambda", "serverless"]],
    ["amazon-ec2", "Amazon EC2", "dev:amazonwebservices", ["ec2"]],
    ["amazon-ecs", "Amazon ECS", "dev:amazonwebservices", ["ecs", "fargate"]],
    ["amazon-rds", "Amazon RDS", "dev:amazonwebservices", ["rds", "aurora"]],
    ["azure", "Microsoft Azure", "dev:azure", ["azure"]],
    ["azure-functions", "Azure Functions", "dev:azure"],
    ["azure-sql", "Azure SQL Database", "dev:azuresqldatabase"],
    ["google-cloud", "Google Cloud", "si:googlecloud", ["gcp"]],
    ["cloud-run", "Cloud Run", "dev:cloudrun"],
    ["google-cloud-storage", "Cloud Storage", "si:googlecloudstorage", ["gcs"]],
    ["vercel", "Vercel", "si"],
    ["netlify", "Netlify", "si"],
    ["cloudflare", "Cloudflare", "si"],
    ["cloudflare-workers", "Cloudflare Workers", "si:cloudflareworkers"],
    ["cloudflare-pages", "Cloudflare Pages", "si:cloudflarepages"],
    ["heroku", "Heroku", "dev"],
    ["ovh", "OVHcloud", "si:ovh", ["ovhcloud"]],
    ["scaleway", "Scaleway", "si"],
    ["clever-cloud", "Clever Cloud", "si:clevercloud"],
    ["scalingo", "Scalingo", "dev"],
    ["digitalocean", "DigitalOcean", "si"],
    ["hetzner", "Hetzner", "si"],
    ["vultr", "Vultr", "si"],
    ["fly-io", "Fly.io", "si:flydotio"],
    ["render", "Render", "si"],
    ["railway", "Railway", "si"],
    ["github-pages", "GitHub Pages", "si:githubpages"],
    ["oracle-cloud", "Oracle Cloud", "dev:oracle", ["oci"]],
    ["alibaba-cloud", "Alibaba Cloud", "si:alibabacloud", ["aliyun"]],
    ["openstack", "OpenStack", "si"],
    ["proxmox", "Proxmox", "si"],
    ["vmware", "VMware", "si", ["vsphere"]],
    ["minio", "MinIO", "si"],
    ["ceph", "Ceph", "si"],
  ],
  conteneurs: [
    ["docker", "Docker", "si"],
    ["docker-compose", "Docker Compose", "si:docker", ["compose"]],
    ["kubernetes", "Kubernetes", "si", ["k8s"]],
    ["helm", "Helm", "si"],
    ["kustomize", "Kustomize", "si:kubernetes"],
    ["podman", "Podman", "si"],
    ["containerd", "containerd", "si"],
    ["openshift", "Red Hat OpenShift", "si:redhatopenshift"],
    ["rancher", "Rancher", "si"],
    ["k3s", "K3s", "si"],
    ["amazon-eks", "Amazon EKS", "dev:amazonwebservices", ["eks"]],
    ["aks", "Azure Kubernetes Service", "dev:azure", ["aks"]],
    ["gke", "Google Kubernetes Engine", "si:googlecloud", ["gke"]],
    ["nomad", "Nomad", "si"],
    ["istio", "Istio", "si"],
    ["linkerd", "Linkerd", "si"],
    ["knative", "Knative", "si"],
    ["portainer", "Portainer", "si"],
    ["harbor", "Harbor", "si"],
    ["minikube", "minikube", "si:kubernetes"],
  ],
  devops: [
    ["git", "Git", "si"],
    ["github", "GitHub", "si"],
    ["gitlab", "GitLab", "si"],
    ["bitbucket", "Bitbucket", "si"],
    ["gitea", "Gitea", "si"],
    ["github-actions", "GitHub Actions", "si:githubactions", ["gha"]],
    ["gitlab-ci", "GitLab CI/CD", "si:gitlab", ["gitlab ci"]],
    ["jenkins", "Jenkins", "si"],
    ["circleci", "CircleCI", "si"],
    ["travis-ci", "Travis CI", "si:travisci"],
    ["azure-devops", "Azure DevOps", "dev:azuredevops", ["azure pipelines"]],
    ["bitbucket-pipelines", "Bitbucket Pipelines", "si:bitbucket"],
    ["teamcity", "TeamCity", "si"],
    ["bamboo", "Bamboo", "si"],
    ["drone", "Drone", "si"],
    ["tekton", "Tekton", "si"],
    ["argocd", "Argo CD", "si:argo", ["argo"]],
    ["flux", "Flux", "si"],
    ["octopus-deploy", "Octopus Deploy", "si:octopusdeploy"],
    ["terraform", "Terraform", "si"],
    ["opentofu", "OpenTofu", "si"],
    ["pulumi", "Pulumi", "si"],
    ["aws-cloudformation", "AWS CloudFormation", "dev:amazonwebservices", ["cloudformation"]],
    ["bicep", "Bicep", "dev:azure", ["arm templates"]],
    ["ansible", "Ansible", "si"],
    ["chef", "Chef", "si"],
    ["puppet", "Puppet", "si"],
    ["saltstack", "Salt", "si:saltproject", ["saltstack"]],
    ["packer", "Packer", "si"],
    ["vagrant", "Vagrant", "si"],
    ["renovate", "Renovate", "si:renovate"],
    ["dependabot", "Dependabot", "si"],
    ["nexus", "Sonatype Nexus", "si:sonatype"],
    ["artifactory", "JFrog Artifactory", "si:jfrog"],
    ["make", "Make", "si:gnu", ["makefile"]],
  ],
  observabilite: [
    ["prometheus", "Prometheus", "si"],
    ["grafana", "Grafana", "si"],
    ["grafana-loki", "Grafana Loki", "dev:grafanaloki", ["loki"]],
    ["grafana-tempo", "Grafana Tempo", "si:grafana", ["tempo"]],
    ["datadog", "Datadog", "si"],
    ["sentry", "Sentry", "si"],
    ["opentelemetry", "OpenTelemetry", "si", ["otel"]],
    ["elastic-stack", "Elastic Stack", "si:elasticstack", ["elk"]],
    ["kibana", "Kibana", "si"],
    ["logstash", "Logstash", "si"],
    ["fluentd", "Fluentd", "si"],
    ["fluent-bit", "Fluent Bit", "si:fluentbit"],
    ["jaeger", "Jaeger", "si", ["jaegertracing"]],
    ["new-relic", "New Relic", "si:newrelic"],
    ["dynatrace", "Dynatrace", "si"],
    ["splunk", "Splunk", "si"],
    ["elastic-apm", "Elastic APM", "si:elastic"],
    ["victoriametrics", "VictoriaMetrics", "si"],
    ["graylog", "Graylog", "si"],
    ["zabbix", "Zabbix", "", [], "#d40000"],
    ["telegraf", "Telegraf", "si:influxdb"],
    ["uptime-kuma", "Uptime Kuma", "si:uptimekuma"],
    ["pagerduty", "PagerDuty", "si"],
    ["amazon-cloudwatch", "Amazon CloudWatch", "dev:amazonwebservices", ["cloudwatch"]],
    ["azure-monitor", "Azure Monitor", "dev:azure", ["application insights"]],
    ["posthog", "PostHog", "si"],
    ["google-analytics", "Google Analytics", "si:googleanalytics", ["ga4"]],
    ["matomo", "Matomo", "si"],
    ["plausible", "Plausible Analytics", "si:plausibleanalytics"],
    ["mixpanel", "Mixpanel", "si"],
  ],
  tests: [
    ["jest", "Jest", "si"],
    ["vitest", "Vitest", "si"],
    ["mocha", "Mocha", "si"],
    ["jasmine", "Jasmine", "si"],
    ["karma", "Karma", "dev"],
    ["testing-library", "Testing Library", "si:testinglibrary"],
    ["playwright", "Playwright", "dev"],
    ["cypress", "Cypress", "si"],
    ["selenium", "Selenium", "si"],
    ["puppeteer", "Puppeteer", "si"],
    ["webdriverio", "WebdriverIO", "si"],
    ["appium", "Appium", "si"],
    ["junit", "JUnit", "si:junit5", ["junit5"]],
    ["mockito", "Mockito", "", [], "#6db33f"],
    ["pytest", "pytest", "si"],
    ["rspec", "RSpec", "dev"],
    ["xunit", "xUnit.net", "si:dotnet", ["nunit", "mstest"]],
    ["cucumber", "Cucumber", "si", ["gherkin", "bdd"]],
    ["robot-framework", "Robot Framework", "si:robotframework"],
    ["msw", "Mock Service Worker", "si:mockserviceworker"],
    ["k6", "Grafana k6", "si", ["load testing"]],
    ["jmeter", "Apache JMeter", "si:apachejmeter"],
    ["gatling", "Gatling", "si"],
    ["locust", "Locust", "si"],
    ["browserstack", "BrowserStack", "dev"],
    ["lighthouse", "Lighthouse", "si"],
    ["sonarqube", "SonarQube", "si:sonarqubeserver", ["sonar"]],
    ["codecov", "Codecov", "si"],
    ["eslint", "ESLint", "si"],
    ["prettier", "Prettier", "si"],
    ["biome", "Biome", "si"],
    ["ruff", "Ruff", "si"],
  ],
  securite: [
    ["keycloak", "Keycloak", "si"],
    ["auth0", "Auth0", "si"],
    ["okta", "Okta", "si"],
    ["oauth", "OAuth 2.0", "dev", ["oauth2"]],
    ["openid", "OpenID Connect", "si:openid", ["oidc"]],
    ["jwt", "JWT", "si:jsonwebtokens", ["json web token"]],
    ["ldap", "LDAP", "", ["active directory"], "#2f5a8b"],
    ["entra-id", "Microsoft Entra ID", "dev:azure", ["azure ad", "aad"]],
    ["amazon-cognito", "Amazon Cognito", "dev:amazonwebservices", ["cognito"]],
    ["firebase-auth", "Firebase Authentication", "si:firebase"],
    ["clerk", "Clerk", "si"],
    ["passport", "Passport.js", "si"],
    ["spring-security", "Spring Security", "si:springsecurity"],
    ["authentik", "authentik", "si"],
    ["ory", "Ory", "dev"],
    ["vault", "HashiCorp Vault", "si", ["secrets"]],
    ["lets-encrypt", "Let's Encrypt", "si:letsencrypt", ["tls", "ssl"]],
    ["owasp", "OWASP", "si"],
    ["snyk", "Snyk", "si"],
    ["trivy", "Trivy", "si"],
    ["wireguard", "WireGuard", "si"],
    ["openvpn", "OpenVPN", "si"],
  ],
  reseau: [
    ["nginx", "NGINX", "si"],
    ["apache-httpd", "Apache HTTP Server", "si:apache", ["httpd", "apache"]],
    ["traefik", "Traefik", "si:traefikproxy"],
    ["haproxy", "HAProxy", "dev"],
    ["caddy", "Caddy", "si"],
    ["envoy", "Envoy", "si:envoyproxy"],
    ["kong", "Kong", "si"],
    ["iis", "IIS", "si:dotnet", ["internet information services"]],
    ["consul", "Consul", "si"],
    ["cilium", "Cilium", "si"],
    ["tailscale", "Tailscale", "si"],
    ["ngrok", "ngrok", "si"],
    ["akamai", "Akamai", "si"],
    ["fastly", "Fastly", "si"],
    ["amazon-cloudfront", "Amazon CloudFront", "dev:amazonwebservices", ["cloudfront", "cdn"]],
    ["amazon-api-gateway", "Amazon API Gateway", "dev:amazonwebservices", ["api gateway"]],
    ["amazon-route53", "Amazon Route 53", "dev:amazonwebservices", ["route53", "dns"]],
    ["azure-front-door", "Azure Front Door", "dev:azure"],
  ],
  cms: [
    ["wordpress", "WordPress", "si"],
    ["drupal", "Drupal", "si"],
    ["joomla", "Joomla", "si"],
    ["ghost", "Ghost", "si"],
    ["strapi", "Strapi", "si"],
    ["directus", "Directus", "si"],
    ["payload-cms", "Payload CMS", "si:payloadcms"],
    ["contentful", "Contentful", "si"],
    ["sanity", "Sanity", "si"],
    ["prismic", "Prismic", "si"],
    ["storyblok", "Storyblok", "si"],
    ["umbraco", "Umbraco", "si"],
    ["sitecore", "Sitecore", "si"],
    ["webflow", "Webflow", "si"],
    ["shopify", "Shopify", "si"],
    ["woocommerce", "WooCommerce", "si"],
    ["magento", "Magento", "dev", ["adobe commerce"]],
    ["prestashop", "PrestaShop", "si"],
    ["medusa", "Medusa", "si"],
    ["odoo", "Odoo", "si"],
  ],
  services: [
    ["stripe", "Stripe", "si"],
    ["paypal", "PayPal", "si"],
    ["adyen", "Adyen", "si"],
    ["paddle", "Paddle", "si"],
    ["twilio", "Twilio", "dev"],
    ["vonage", "Vonage", "si"],
    ["sendgrid", "SendGrid", "", [], "#1a82e2"],
    ["mailgun", "Mailgun", "si"],
    ["mailchimp", "Mailchimp", "si"],
    ["brevo", "Brevo", "si", ["sendinblue"]],
    ["resend", "Resend", "si"],
    ["amazon-ses", "Amazon SES", "dev:amazonwebservices", ["ses"]],
    ["firebase-cloud-messaging", "Firebase Cloud Messaging", "si:firebase", ["fcm", "push"]],
    ["algolia", "Algolia", "si"],
    ["google-maps", "Google Maps", "si:googlemaps"],
    ["mapbox", "Mapbox", "si"],
    ["openstreetmap", "OpenStreetMap", "si", ["osm"]],
    ["leaflet", "Leaflet", "si"],
    ["cloudinary", "Cloudinary", "si"],
    ["slack", "Slack", "dev"],
    ["discord", "Discord", "si"],
    ["microsoft-teams", "Microsoft Teams", "", ["teams"], "#6264a7"],
    ["telegram", "Telegram", "si"],
    ["whatsapp", "WhatsApp", "si"],
    ["zapier", "Zapier", "si"],
    ["make-com", "Make", "si:make", ["integromat"]],
    ["intercom", "Intercom", "si"],
    ["zendesk", "Zendesk", "si"],
    ["hubspot", "HubSpot", "si"],
    ["salesforce", "Salesforce", "dev"],
    ["sap", "SAP", "si"],
    ["airtable", "Airtable", "si"],
    ["google-workspace", "Google Workspace", "si:google", ["gmail", "google drive"]],
  ],
  api: [
    ["rest", "REST", "", ["rest api", "http"], "#0f766e"],
    ["openapi", "OpenAPI", "si:openapiinitiative", ["oas"]],
    ["swagger", "Swagger", "si"],
    ["graphql", "GraphQL", "si"],
    ["apollo-graphql", "Apollo GraphQL", "si:apollographql", ["apollo"]],
    ["relay", "Relay", "si"],
    ["hasura", "Hasura", "si"],
    ["grpc", "gRPC", "dev:grpc:plain"],
    ["trpc", "tRPC", "si"],
    ["json", "JSON", "si"],
    ["xml", "XML", "dev"],
    ["webhooks", "Webhooks", "", ["webhook"], "#c73a63"],
    ["postman", "Postman", "si"],
    ["insomnia", "Insomnia", "si"],
    ["bruno", "Bruno", "si"],
    ["hoppscotch", "Hoppscotch", "si"],
    ["axios", "Axios", "si"],
    ["zod", "Zod", "si"],
    ["swr", "SWR", "si"],
  ],
  outils: [
    ["vscode", "Visual Studio Code", "dev", ["vs code"]],
    ["visual-studio", "Visual Studio", "dev:visualstudio"],
    ["intellij-idea", "IntelliJ IDEA", "si:intellijidea", ["intellij"]],
    ["webstorm", "WebStorm", "si"],
    ["pycharm", "PyCharm", "si"],
    ["android-studio", "Android Studio", "si:androidstudio"],
    ["xcode", "Xcode", "si"],
    ["eclipse", "Eclipse IDE", "si:eclipseide"],
    ["cursor", "Cursor", "si"],
    ["vim", "Vim", "si"],
    ["neovim", "Neovim", "si"],
    ["npm", "npm", "si"],
    ["pnpm", "pnpm", "si"],
    ["yarn", "Yarn", "si"],
    ["nx", "Nx", "si"],
    ["turborepo", "Turborepo", "si"],
    ["maven", "Apache Maven", "si:apachemaven"],
    ["gradle", "Gradle", "si"],
    ["bazel", "Bazel", "si"],
    ["cmake", "CMake", "si"],
    ["nuget", "NuGet", "si"],
    ["composer", "Composer", "", [], "#885630"],
    ["cargo", "Cargo", "si:rust"],
    ["pip", "pip / PyPI", "si:pypi", ["pypi"]],
    ["poetry", "Poetry", "si"],
    ["uv", "uv", "si"],
    ["dbeaver", "DBeaver", "si"],
    ["pgadmin", "pgAdmin", "si:postgresql"],
    ["ubuntu", "Ubuntu", "si"],
    ["debian", "Debian", "si"],
    ["red-hat", "Red Hat Enterprise Linux", "si:redhat", ["rhel"]],
    ["alpine-linux", "Alpine Linux", "si:alpinelinux"],
    ["markdown", "Markdown", "si"],
    ["yaml", "YAML", "si"],
    ["mermaid", "Mermaid", "si"],
    ["drawio", "draw.io", "si:diagramsdotnet", ["diagrams.net"]],
    ["excalidraw", "Excalidraw", "si"],
    ["figma", "Figma", "si"],
    ["jira", "Jira", "si"],
    ["confluence", "Confluence", "si"],
    ["notion", "Notion", "si"],
    ["linear", "Linear", "si"],
    ["claude-code", "Claude Code", "dev:claudecode"],
  ],
};

// ---------------------------------------------------------------------------------------------

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(SCRIPT_DIR, "..");
const SI_DIR = path.join(UI_DIR, "node_modules", "simple-icons");
const DEV_DIR = path.join(UI_DIR, "node_modules", "devicon");
const OUT_FILE = path.join(UI_DIR, "src", "technos", "logos.generated.ts");

/** Au-delà, un logo devicon `original` est remplacé par `plain`, puis abandonné. */
const MAX_DEVICON_BYTES = 15 * 1024;
/** Au-delà, un logo simple-icons est refusé (choisir une autre source dans le catalogue). */
const MAX_SIMPLE_ICONS_BYTES = 25 * 1024;

interface SiData {
  slug: string;
  title: string;
  hex: string;
}
interface DevData {
  name: string;
  color: string;
  versions: { svg: string[] };
}

const siData = new Map<string, SiData>(
  (
    JSON.parse(readFileSync(path.join(SI_DIR, "data", "simple-icons.json"), "utf8")) as SiData[]
  ).map((d) => [d.slug, d]),
);
const devData = new Map<string, DevData>(
  (JSON.parse(readFileSync(path.join(DEV_DIR, "devicon.json"), "utf8")) as DevData[]).map((d) => [
    d.name,
    d,
  ]),
);
const siVersion = (
  JSON.parse(readFileSync(path.join(SI_DIR, "package.json"), "utf8")) as {
    version: string;
  }
).version;
const devVersion = (
  JSON.parse(readFileSync(path.join(DEV_DIR, "package.json"), "utf8")) as {
    version: string;
  }
).version;

const errors: string[] = [];
const notes: string[] = [];

function normHex(hex: string): string {
  const h = hex.replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(h)) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
  if (/^[0-9a-f]{6}$/.test(h)) return `#${h}`;
  throw new Error(`couleur invalide : ${hex}`);
}

/** Luminance relative WCAG d'une couleur `#rrggbb`. */
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/** Assombrit une couleur trop claire pour rester lisible sur la tuile blanche. */
function darkenForWhiteTile(hex: string): string {
  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);
  // Blanc ou gris clair : la marque s'affiche en noir sur fond clair.
  if (Math.max(r, g, b) - Math.min(r, g, b) < 32) return "#000000";
  let out = hex;
  while (luminance(out) > 0.6) {
    r = Math.round(r * 0.85);
    g = Math.round(g * 0.85);
    b = Math.round(b * 0.85);
    out = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Tronque à 3 décimales les nombres d'une donnée de tracé, textuellement, sans changer leur
 * découpage : `1.2.5` se lit « 1.2 » puis « .5 », et les drapeaux d'arc collés (`011.5`) gardent
 * leur partie entière telle quelle. Un nombre devenu entier reçoit un séparateur si besoin.
 */
function roundPathNumbers(value: string): string {
  return value.replace(
    /(\d*\.\d+|\d+)(e[-+]?\d+)?/gi,
    (tok: string, _n: string, exp: string | undefined, offset: number, all: string) => {
      const dot = tok.indexOf(".");
      if (exp || dot < 0 || tok.length - dot - 1 <= 3) return tok;
      const intPart = tok.slice(0, dot);
      const frac = tok.slice(dot + 1, dot + 4).replace(/0+$/, "");
      if (frac) return `${intPart}.${frac}`;
      let out = intPart || "0";
      if (all[offset + tok.length] === ".") out += " ";
      if (!intPart && /[\d.]/.test(all[offset - 1] ?? "")) out = ` ${out}`;
      return out;
    },
  );
}

/** Minification par expressions régulières (pas de dépendance svgo). */
function minifySvg(raw: string, idPrefix: string): string {
  let s = raw
    .replace(/<\?xml[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/g, "")
    .replace(/<title[\s\S]*?<\/title>/g, "")
    .replace(/<desc[\s\S]*?<\/desc>/g, "")
    .replace(/<sodipodi:[\s\S]*?(\/>|<\/sodipodi:[a-z]+>)/g, "")
    .replace(/<inkscape:[\s\S]*?(\/>|<\/inkscape:[a-z]+>)/g, "")
    .replace(
      /\s(sodipodi|inkscape|xmlns:sodipodi|xmlns:inkscape|xmlns:dc|xmlns:cc|xmlns:rdf|xmlns:svg|xml:space|data-[a-z-]+)(:[a-z-]+)?="[^"]*"/g,
      "",
    )
    // Sans <style> (refusé plus bas), les classes ne servent à rien et fuiraient dans la page.
    .replace(/\sclass="[^"]*"/g, "")
    .replace(/\s+/g, " ")
    .replace(/>\s+</g, "><")
    .replace(/\s*(\/?>)/g, "$1")
    .trim();

  // Arrondi à 3 décimales des coordonnées (attributs `d` et `points` seulement).
  s = s.replace(/\s(d|points)="([^"]*)"/g, (_m, name: string, value: string) => {
    return ` ${name}="${roundPathNumbers(value)}"`;
  });

  // Racine : ne garder que xmlns(+xlink), viewBox et fill.
  const rootMatch = /^<svg\b([^>]*)>/.exec(s);
  if (!rootMatch) throw new Error("pas de racine <svg>");
  const attrs = rootMatch[1]!;
  const attr = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(attrs)?.[1];
  let viewBox = attr("viewBox");
  if (!viewBox) {
    const w = attr("width");
    const h = attr("height");
    if (!w || !h) throw new Error("ni viewBox ni width/height");
    viewBox = `0 0 ${parseFloat(w)} ${parseFloat(h)}`;
  }
  const needsXlink = /xlink:/.test(s.slice(rootMatch[0].length));
  const fill = attr("fill");
  const root =
    `<svg xmlns="http://www.w3.org/2000/svg"` +
    (needsXlink ? ` xmlns:xlink="http://www.w3.org/1999/xlink"` : "") +
    ` viewBox="${viewBox}"` +
    (fill ? ` fill="${fill}"` : "") +
    ">";
  s = root + s.slice(rootMatch[0].length);

  // Préfixe des id (dégradés, masques…) : évite les collisions entre SVG insérés en ligne.
  const ids = [...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
  for (const id of new Set(ids)) {
    const nid = `${idPrefix}-${id}`;
    const e = escapeRe(id);
    s = s
      .replace(new RegExp(`\\sid="${e}"`, "g"), ` id="${nid}"`)
      .replace(new RegExp(`url\\(#${e}\\)`, "g"), `url(#${nid})`)
      .replace(new RegExp(`href="#${e}"`, "g"), `href="#${nid}"`);
  }
  if (/<style/.test(s)) throw new Error("balise <style> (classes globales) non supportée");
  return s;
}

function fromSimpleIcons(id: string, slug: string): { svg: string; color: string } | null {
  const data = siData.get(slug);
  const file = path.join(SI_DIR, "icons", `${slug}.svg`);
  if (!data || !existsSync(file)) {
    errors.push(`${id} : icône simple-icons « ${slug} » introuvable`);
    return null;
  }
  const color = normHex(data.hex);
  let fill = color;
  if (luminance(color) > 0.6) {
    fill = darkenForWhiteTile(color);
    notes.push(`${id} : couleur ${color} trop claire pour la tuile blanche, logo peint en ${fill}`);
  }
  const svg = minifySvg(readFileSync(file, "utf8"), id).replace(
    /^<svg ([^>]*?)( fill="[^"]*")?>/,
    `<svg $1 fill="${fill}">`,
  );
  if (Buffer.byteLength(svg) > MAX_SIMPLE_ICONS_BYTES) {
    errors.push(`${id} : simple-icons « ${slug} » trop lourd (${Buffer.byteLength(svg)} o)`);
    return null;
  }
  return { svg, color };
}

function fromDevicon(id: string, spec: string): { svg: string; color: string } | null {
  const [name, forced] = spec.split(":") as [string, string | undefined];
  const data = devData.get(name);
  if (!data) {
    errors.push(`${id} : icône devicon « ${name} » introuvable`);
    return null;
  }
  const color = normHex(data.color);
  const variants = forced ? [forced] : ["original", "plain", "line"];
  for (const v of variants) {
    const file = path.join(DEV_DIR, "icons", name, `${name}-${v}.svg`);
    if (!existsSync(file)) continue;
    let svg: string;
    try {
      svg = minifySvg(readFileSync(file, "utf8"), id);
    } catch (e) {
      notes.push(`${id} : devicon ${name}-${v} ignoré (${(e as Error).message})`);
      continue;
    }
    if (Buffer.byteLength(svg) > MAX_DEVICON_BYTES) {
      notes.push(`${id} : devicon ${name}-${v} trop lourd (${Buffer.byteLength(svg)} o)`);
      continue;
    }
    // Les variantes monochromes devicon n'ont pas toujours de couleur : on peint avec la marque.
    if (v !== "original" && !/fill="#|fill:#|stop-color/.test(svg)) {
      svg = svg.replace(/^<svg ([^>]*?)( fill="[^"]*")?>/, `<svg $1 fill="${color}">`);
    }
    return { svg, color };
  }
  notes.push(`${id} : aucun logo devicon « ${name} » exploitable`);
  return null;
}

interface Techno {
  id: string;
  name: string;
  category: TechnoCategory;
  color: string;
  svg: string;
  aliases?: string[];
}

const technos: Techno[] = [];
const seen = new Set<string>();
for (const [category, entries] of Object.entries(CATALOG) as [TechnoCategory, Entry[]][]) {
  for (const [id, name, logo, aliases, forcedColor] of entries) {
    if (seen.has(id)) errors.push(`${id} : identifiant en double`);
    seen.add(id);
    let res: { svg: string; color: string } | null = null;
    if (logo === "si" || logo.startsWith("si:")) {
      res = fromSimpleIcons(id, logo === "si" ? id : logo.slice(3));
    } else if (logo === "dev" || logo.startsWith("dev:")) {
      res = fromDevicon(id, logo === "dev" ? id : logo.slice(4));
    } else if (logo !== "") {
      errors.push(`${id} : source de logo inconnue « ${logo} »`);
    }
    const color = forcedColor ? normHex(forcedColor) : (res?.color ?? "#64748b");
    const t: Techno = { id, name, category, color, svg: res?.svg ?? "" };
    if (aliases && aliases.length > 0) t.aliases = aliases;
    technos.push(t);
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

const header = `/**
 * Catalogue des technos du canvas d'architecture.
 *
 * FICHIER GÉNÉRÉ — NE PAS MODIFIER À LA MAIN.
 * Source : scripts/gen-technos.ts — régénérer avec \`pnpm --dir plugins/gestion-projet/ui gen:technos\`.
 *
 * Logos :
 * - simple-icons ${siVersion} — https://simpleicons.org — licence CC0 1.0 (domaine public).
 *   Les marques restent la propriété de leurs détenteurs ; voir le DISCLAIMER de simple-icons.
 * - devicon ${devVersion} — https://devicon.dev — licence MIT, Copyright (c) 2015 konpa.
 */
`;

const types = `export type TechnoCategory =
${(Object.keys(CATALOG) as TechnoCategory[]).map((c) => `  | ${JSON.stringify(c)}`).join("\n")};

export interface Techno {
  /** identifiant stable en minuscules (\`react\`, \`spring-boot\`, \`postgresql\`) */
  id: string;
  name: string;
  category: TechnoCategory;
  /** couleur de marque \`#rrggbb\` */
  color: string;
  /** balisage SVG complet (\`<svg …viewBox…>…</svg>\`), ou "" si aucun logo */
  svg: string;
  /** mots de recherche en plus du nom (ex. ["postgres","pg"]) */
  aliases?: string[];
}
`;

const body = `export const TECHNOS: Techno[] = ${JSON.stringify(technos)};\n`;
const prettierConfig = (await prettier.resolveConfig(OUT_FILE)) ?? {};
const output = await prettier.format(`${header}\n${types}\n${body}`, {
  ...prettierConfig,
  filepath: OUT_FILE,
});
writeFileSync(OUT_FILE, output);

// Bilan.
const byCat = new Map<string, number>();
for (const t of technos) byCat.set(t.category, (byCat.get(t.category) ?? 0) + 1);
const missing = technos.filter((t) => !t.svg).map((t) => t.id);
for (const n of notes) console.log(`note — ${n}`);
console.log(
  `${technos.length} technos, ${missing.length} sans logo, ${(Buffer.byteLength(output) / 1024).toFixed(0)} Ko`,
);
console.log([...byCat].map(([c, n]) => `${c}: ${n}`).join(", "));
if (missing.length > 0) console.log(`sans logo : ${missing.join(", ")}`);
