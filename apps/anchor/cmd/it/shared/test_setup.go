package itshared

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jaswdr/faker/v2"

	"anchor/cmd/app"
	"anchor/internal/repository"
	"anchor/internal/service"
	sessionservice "anchor/internal/session/service"

	_ "github.com/lib/pq" // Required for PostgreSQL driver
	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
)

// TestLogger discards until SetupTest replaces it, so a package-level copy
// taken before (cmd/it/service) is usable, as the zero zerolog.Logger was.
var TestLogger = slog.New(slog.DiscardHandler) //nolint:gochecknoglobals // Required for test setup

var (
	SQLDB                        *sql.DB                                     //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	ServerURL                    string                                      //nolint:gochecknoglobals // Required for test setup
	APIKeyService                service.ProductAPIKeyService                //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	OrganizationAPIKeyService    service.OrganizationAPIKeyService           //nolint:gochecknoglobals // Required for org API key validation tests
	PermissionRepository         repository.ProductPermissionRepository      //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	OrganizationAPIKeyRepository repository.OrganizationAPIKeyRepository     //nolint:gochecknoglobals // Required for org API key validation tests
	OrganizationRepository       repository.OrganizationRepository           //nolint:gochecknoglobals // Required for org-scoped service tests
	ProductRepository            repository.ProductRepository                //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	ProductUserRepository        repository.ProductUserRepository            //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	OrgMembershipRepository      repository.OrganizationMembershipRepository //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	TenantRepository             repository.TenantRepository                 //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	UserRepository               repository.UserRepository                   //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	PlatformTenantUserRepo       repository.PlatformTenantUserRepository     //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	JWTHelper                    service.JWTHelper                           //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	SessionService               sessionservice.Service                      //nolint:gochecknoglobals // Required for DSL/repo-backed tests
	setupOnce                    sync.Once                                   //nolint:gochecknoglobals,unused // Required for test setup
	postgresContainer            testcontainers.Container                    //nolint:gochecknoglobals // Required for test setup
	redisContainer               testcontainers.Container                    //nolint:gochecknoglobals // Required for test setup
	Faker                        = faker.New()                               //nolint:gochecknoglobals // Required for test setup
)

const postgresReadyLogOccurrences = 2

const defaultTestEncryptionKey = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA="

const defaultTestPostgresValue = "anchor"

const defaultTestJWTSecret = "secret"

type TestConfig struct {
	EnableRedis                  bool
	PopulateRepositories         bool
	APIKeyService                *service.ProductAPIKeyService
	OrganizationAPIKeyService    *service.OrganizationAPIKeyService
	APIKeyRepository             *repository.ProductAPIKeyRepository
	OrganizationAPIKeyRepository *repository.OrganizationAPIKeyRepository
	OrganizationRepository       *repository.OrganizationRepository
	PermissionRepository         *repository.ProductPermissionRepository
	ProductRepository            *repository.ProductRepository
	ProductUserRepository        *repository.ProductUserRepository
	OrgMembershipRepository      *repository.OrganizationMembershipRepository
	TenantRepository             *repository.TenantRepository
	UserRepository               *repository.UserRepository
	PlatformUserRepository       *repository.PlatformTenantUserRepository
	JWTHelper                    *service.JWTHelper
	SessionService               *sessionservice.Service
	// Populate copies values the App built, beyond the standard
	// repository/service set, into the package's own variables. It runs once
	// the App is built, before its components start.
	Populate  func(c *app.Components)
	AfterInit func()
	// AfterRun runs once the package's tests have finished, before the shared
	// containers are torn down. Packages use it to release their own process-wide
	// resources (e.g. mailpit.StopShared); a defer in TestMain would never run
	// because RunTestMain exits the process.
	AfterRun func()
	// CheckAfterRun runs once the package's tests passed; an error fails the
	// package, for a rule that holds over the whole suite.
	CheckAfterRun func() error
}

func SetupTest(config TestConfig) func() {
	logLevel := slog.LevelInfo
	if levelStr := os.Getenv("TEST_LOG_LEVEL"); levelStr != "" {
		if lvl, err := log.ParseLevel(levelStr); err == nil {
			logLevel = lvl
		}
	}
	TestLogger = slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{AddSource: true, Level: logLevel})).
		With(slog.String("service", "shared_test_setup"))
	testLogger := TestLogger
	testLogger.Info("Setting up shared resources...")

	configPath := filepath.Join(".", "application.yaml")
	if _, err := os.Stat(configPath); os.IsNotExist(err) {
		panic(fmt.Sprintf("application.yaml not found at expected path '%s': %v", configPath, err))
	}
	if err := os.Setenv("CONFIG_PATH", configPath); err != nil {
		panic(fmt.Sprintf("Failed to set CONFIG_PATH: %v", err))
	}
	if err := os.Setenv("LOG_REQUEST_BODY", "true"); err != nil {
		panic(fmt.Sprintf("Failed to set LOG_REQUEST_BODY: %v", err))
	}
	// Secrets come from the environment only: a config file holds none.
	for name, value := range map[string]string{
		"APP_ENCRYPTION_KEY": defaultTestEncryptionKey,
		"ADMIN_JWT_SECRET":   defaultTestJWTSecret,
		"POSTGRES_PASSWORD":  defaultTestPostgresValue,
	} {
		if strings.TrimSpace(os.Getenv(name)) == "" {
			if err := os.Setenv(name, value); err != nil {
				panic(fmt.Sprintf("Failed to set %s: %v", name, err))
			}
		}
	}
	testLogger.Info("Set NANOSTACK_CONFIG_PATH for application", slog.String("path", configPath))

	ctx := context.Background()
	var teardownFuncs []func()

	if addr := os.Getenv(externalPostgresEnv); addr != "" {
		useExternalPostgres(ctx, testLogger, addr)
	} else {
		postgresContainer = setupPostgres(ctx, testLogger)
		teardownFuncs = append(
			teardownFuncs, func() {
				if err := postgresContainer.Terminate(ctx); err != nil {
					testLogger.ErrorContext(ctx, "Failed to terminate postgres container", log.Err(err))
				} else {
					testLogger.InfoContext(ctx, "Postgres container terminated")
				}
			},
		)
	}

	if addr := os.Getenv(externalRedisEnv); config.EnableRedis && addr != "" {
		useExternalRedis(ctx, testLogger, addr)
	} else if config.EnableRedis {
		redisContainer = setupRedis(ctx, testLogger)
		teardownFuncs = append(
			teardownFuncs, func() {
				if err := redisContainer.Terminate(ctx); err != nil {
					testLogger.ErrorContext(ctx, "Failed to terminate redis container", log.Err(err))
				} else {
					testLogger.InfoContext(ctx, "Redis container terminated")
				}
			},
		)
	}

	stopApp := setupAppServer(testLogger, config)
	teardownFuncs = append(teardownFuncs, stopApp)

	teardown := func() {
		testLogger.InfoContext(ctx, "Tearing down shared resources...")
		for _, teardownFunc := range slices.Backward(teardownFuncs) {
			teardownFunc()
		}
		testLogger.InfoContext(ctx, "Shared resources teardown complete")
	}

	testLogger.InfoContext(ctx, "Shared resources setup complete")
	return teardown
}

func setupPostgres(ctx context.Context, testLogger *slog.Logger) testcontainers.Container {
	req := testcontainers.ContainerRequest{
		Image:        "timescale/timescaledb:2.23.0-pg18",
		ExposedPorts: []string{"5432/tcp"},
		WaitingFor: wait.ForAll(
			wait.ForListeningPort("5432/tcp"),
			wait.ForLog("database system is ready to accept connections").WithOccurrence(postgresReadyLogOccurrences),
		).
			WithDeadline(2 * time.Minute), //nolint:mnd // Reasonable timeout for container startup

		Env: map[string]string{
			"POSTGRES_DB":       defaultTestPostgresValue,
			"POSTGRES_USER":     defaultTestPostgresValue,
			"POSTGRES_PASSWORD": defaultTestPostgresValue,
			// timescaledb-tune reads the container's memory.max, which a nested
			// Docker daemon (CI's Dagger engine) does not provide; it panics and
			// Postgres exits with code 2. The tests need no tuning.
			"NO_TS_TUNE": "true",
		},
		// The database dies with the container, so it needs no crash safety. Without
		// these a suite writes 1.4 GB to disk instead of 0.4 GB, and waits for it.
		Cmd: []string{"-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"},
	}
	container, err := testcontainers.GenericContainer(
		ctx, testcontainers.GenericContainerRequest{
			ContainerRequest: req,
			Started:          true,
		},
	)
	if err != nil {
		panic(fmt.Sprintf("Failed to start postgres container: %v", err))
	}

	host, err := container.Host(ctx)
	if err != nil {
		if termErr := container.Terminate(ctx); termErr != nil {
			testLogger.ErrorContext(ctx, "Failed to terminate container after host error", log.Err(termErr))
		}
		panic(fmt.Sprintf("Failed to get container host: %v", err))
	}
	port, err := container.MappedPort(ctx, "5432")
	if err != nil {
		if termErr := container.Terminate(ctx); termErr != nil {
			testLogger.ErrorContext(ctx, "Failed to terminate container after port error", log.Err(termErr))
		}
		panic(fmt.Sprintf("Failed to get container port: %v", err))
	}
	if setenvErr := os.Setenv("POSTGRES_HOST", host); setenvErr != nil {
		panic(fmt.Sprintf("Failed to set POSTGRES_HOST: %v", setenvErr))
	}
	if setenvErr := os.Setenv("POSTGRES_PORT", port.Port()); setenvErr != nil {
		panic(fmt.Sprintf("Failed to set POSTGRES_PORT: %v", setenvErr))
	}
	testLogger.InfoContext(ctx, "PostgreSQL container started",
		slog.String("host", host),
		slog.String("port", port.Port()),
	)

	return container
}

func setupRedis(ctx context.Context, testLogger *slog.Logger) testcontainers.Container {
	req := testcontainers.ContainerRequest{
		Image:        "redis:7-alpine",
		ExposedPorts: []string{"6379/tcp"},
		WaitingFor: wait.ForListeningPort("6379/tcp").
			WithStartupTimeout(2 * time.Minute), //nolint:mnd // Reasonable timeout for container startup
	}
	container, err := testcontainers.GenericContainer(
		ctx, testcontainers.GenericContainerRequest{
			ContainerRequest: req,
			Started:          true,
		},
	)
	if err != nil {
		panic(fmt.Sprintf("Failed to start redis container: %v", err))
	}

	host, err := container.Host(ctx)
	if err != nil {
		if termErr := container.Terminate(ctx); termErr != nil {
			testLogger.ErrorContext(ctx, "Failed to terminate redis container after host error", log.Err(termErr))
		}
		panic(fmt.Sprintf("Failed to get redis container host: %v", err))
	}
	port, err := container.MappedPort(ctx, "6379")
	if err != nil {
		if termErr := container.Terminate(ctx); termErr != nil {
			testLogger.ErrorContext(ctx, "Failed to terminate redis container after port error", log.Err(termErr))
		}
		panic(fmt.Sprintf("Failed to get redis container port: %v", err))
	}
	if setenvErr := os.Setenv(
		"REDIS_ADDRESS", fmt.Sprintf("%s:%s", host, port.Port()),
	); setenvErr != nil {
		panic(fmt.Sprintf("Failed to set REDIS_ADDRESS: %v", setenvErr))
	}
	if setenvErr := os.Setenv("REDIS_PASSWORD", ""); setenvErr != nil {
		panic(fmt.Sprintf("Failed to set REDIS_PASSWORD: %v", setenvErr))
	}
	if setenvErr := os.Setenv("REDIS_DB", "0"); setenvErr != nil {
		panic(fmt.Sprintf("Failed to set REDIS_DB: %v", setenvErr))
	}
	testLogger.InfoContext(ctx, "Redis container started",
		slog.String("host", host),
		slog.String("port", port.Port()),
	)

	return container
}

// CI starts Postgres and Redis while the tests compile (.github/workflows/go.yml)
// and names them here as host:port, which saves the suite the 5 s it took to
// start its own containers. Each job's runner holds one suite, so the
// database is fresh.
const (
	externalPostgresEnv = "ANCHOR_IT_POSTGRES_ADDR"
	externalRedisEnv    = "ANCHOR_IT_REDIS_ADDR"
	externalWait        = 2 * time.Minute
	externalPoll        = 200 * time.Millisecond
)

// useExternalPostgres waits until the Postgres at addr answers a query. The
// image's init server listens on no TCP port, so an answer means the final
// server is up.
func useExternalPostgres(ctx context.Context, testLogger *slog.Logger, addr string) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		panic(fmt.Sprintf("%s=%q is not host:port: %v", externalPostgresEnv, addr, err))
	}
	url := fmt.Sprintf("postgres://%s:%s@%s/%s?sslmode=disable",
		defaultTestPostgresValue, os.Getenv("POSTGRES_PASSWORD"), addr, defaultTestPostgresValue)
	waitFor(externalPostgresEnv, addr, func() error {
		db, openErr := sql.Open("postgres", url)
		if openErr != nil {
			return openErr
		}
		defer func() { _ = db.Close() }()
		return db.PingContext(ctx)
	})
	for name, value := range map[string]string{"POSTGRES_HOST": host, "POSTGRES_PORT": port} {
		if setenvErr := os.Setenv(name, value); setenvErr != nil {
			panic(fmt.Sprintf("Failed to set %s: %v", name, setenvErr))
		}
	}
	testLogger.InfoContext(ctx, "Using the PostgreSQL CI started", slog.String("addr", addr))
}

// useExternalRedis waits until the Redis at addr answers PING.
func useExternalRedis(ctx context.Context, testLogger *slog.Logger, addr string) {
	waitFor(externalRedisEnv, addr, func() error {
		dialer := net.Dialer{Timeout: time.Second}
		conn, dialErr := dialer.DialContext(ctx, "tcp", addr)
		if dialErr != nil {
			return dialErr
		}
		defer func() { _ = conn.Close() }()
		if deadlineErr := conn.SetDeadline(time.Now().Add(time.Second)); deadlineErr != nil {
			return deadlineErr
		}
		if _, writeErr := conn.Write([]byte("PING\r\n")); writeErr != nil {
			return writeErr
		}
		reply := make([]byte, len("+PONG"))
		if _, readErr := io.ReadFull(conn, reply); readErr != nil {
			return readErr
		}
		if string(reply) != "+PONG" {
			return fmt.Errorf("redis answered %q", reply)
		}
		return nil
	})
	for name, value := range map[string]string{"REDIS_ADDRESS": addr, "REDIS_PASSWORD": "", "REDIS_DB": "0"} {
		if setenvErr := os.Setenv(name, value); setenvErr != nil {
			panic(fmt.Sprintf("Failed to set %s: %v", name, setenvErr))
		}
	}
	testLogger.InfoContext(ctx, "Using the Redis CI started", slog.String("addr", addr))
}

func waitFor(env, addr string, ready func() error) {
	deadline := time.Now().Add(externalWait)
	for {
		err := ready()
		if err == nil {
			return
		}
		if time.Now().After(deadline) {
			panic(fmt.Sprintf("%s=%s did not answer within %s: %v", env, addr, externalWait, err))
		}
		time.Sleep(externalPoll)
	}
}

// populate copies the built values into the TestConfig targets, as
// fx.Populate did. Components are named by nanostack gen wire (cmd/app/wire.gen.go).
func populate(config TestConfig, c *app.Components) {
	if config.PopulateRepositories {
		set(config.APIKeyService, c.ProductAPIKeyService)
		set(config.OrganizationAPIKeyService, c.OrganizationAPIKeyService)
		set(config.APIKeyRepository, c.ProductAPIKeyRepository)
		set(config.OrganizationAPIKeyRepository, c.OrganizationAPIKeyRepository)
		set(config.OrganizationRepository, c.OrganizationRepository)
		set(config.PermissionRepository, c.ProductPermissionRepository)
		set(config.ProductRepository, c.ProductRepository)
		set(config.ProductUserRepository, c.ProductUserRepository)
		set(config.OrgMembershipRepository, c.OrganizationMembershipRepository)
		set(config.TenantRepository, c.TenantRepository)
		set(config.UserRepository, c.UserRepository)
		set(config.PlatformUserRepository, c.PlatformTenantUserRepository)
		set(config.JWTHelper, c.JWTHelper)
		set(config.SessionService, c.SessionServiceService)
	}
	if config.Populate != nil {
		config.Populate(c)
	}
}

func set[T any](target *T, value T) {
	if target != nil {
		*target = value
	}
}

// startApp binds the configuration of the suite's application.yaml, builds
// the App as cmd/main.go does and runs it until the returned stop is called.
// The returned channel is closed when the App stops, on stop or on an error of
// its own.
func startApp(testLogger *slog.Logger, config TestConfig) (func(), <-chan struct{}) {
	ctx := context.Background()
	cfg, err := app.LoadConfig(ctx)
	if err != nil {
		panic(fmt.Sprintf("Failed to load the application config: %v", err))
	}
	anchor, components, err := app.BuildComponents(ctx, cfg, app.Overrides{})
	if err != nil {
		panic(fmt.Sprintf("Failed to build the application: %v", err))
	}
	SQLDB = components.SQLDB
	populate(config, components)

	runCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		testLogger.Info("Starting Anchor application...")
		if runErr := anchor.Run(runCtx); runErr != nil {
			testLogger.Error("Anchor application stopped with an error", log.Err(runErr))
		}
		testLogger.Info("Anchor application finished")
	}()
	return func() {
		cancel()
		<-done
	}, done
}

func setupAppServer(testLogger *slog.Logger, config TestConfig) func() {
	randomAppPort := strconv.Itoa(mustAllocateFreePort())
	if err := os.Setenv("SERVER_PORT", randomAppPort); err != nil {
		panic(fmt.Sprintf("Failed to set SERVER_PORT: %v", err))
	}
	testLogger.Info("Assigned app server port", slog.String("port", randomAppPort))

	stop, exited := startApp(testLogger, config)

	ServerURL = "http://localhost:" + os.Getenv("SERVER_PORT")
	testLogger.Info("Waiting for server health check...", slog.String("url", ServerURL))

	ok := false
	for range 120 {
		select {
		case <-exited:
			// Fail now instead of polling /health for two minutes: the App
			// stopped (a database starting or refusing connections, a bad
			// config), and its error is in the log above.
			panic("Anchor application stopped before its health check passed")
		default:
		}
		req, reqErr := http.NewRequestWithContext(
			context.Background(), http.MethodGet, ServerURL+"/health", nil,
		)
		if reqErr != nil {
			testLogger.Debug("Health check request error", log.Err(reqErr))
			time.Sleep(time.Second)
			continue
		}
		resp, err := http.DefaultClient.Do(req)
		if err == nil && resp.StatusCode == http.StatusOK {
			ok = true
			if closeErr := resp.Body.Close(); closeErr != nil {
				testLogger.Error("Failed to close response body", log.Err(closeErr))
			}
			break
		}
		if resp != nil {
			testLogger.Debug("Health check failed", slog.Int("status", resp.StatusCode))
			if closeErr := resp.Body.Close(); closeErr != nil {
				testLogger.Error("Failed to close response body", log.Err(closeErr))
			}
		} else if err != nil {
			testLogger.Debug("Health check connection error", log.Err(err))
		}
		time.Sleep(time.Second)
	}
	if !ok {
		panic("Server did not become healthy in time")
	}

	testLogger.Info("Server health check successful")
	return stop
}

func mustAllocateFreePort() int {
	listener, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	if err != nil {
		panic(fmt.Sprintf("Failed to allocate free port: %v", err))
	}
	defer func() {
		_ = listener.Close()
	}()

	addr, ok := listener.Addr().(*net.TCPAddr)
	if !ok {
		panic(fmt.Sprintf("Unexpected listener address type: %T", listener.Addr()))
	}

	return addr.Port
}

func RunTestMain(m *testing.M, config TestConfig) {
	teardown := SetupTest(config)
	if config.APIKeyService != nil {
		APIKeyService = *config.APIKeyService
	}
	if config.OrganizationAPIKeyService != nil {
		OrganizationAPIKeyService = *config.OrganizationAPIKeyService
	}
	if config.OrganizationAPIKeyRepository != nil {
		OrganizationAPIKeyRepository = *config.OrganizationAPIKeyRepository
	}
	if config.OrganizationRepository != nil {
		OrganizationRepository = *config.OrganizationRepository
	}
	if config.PermissionRepository != nil {
		PermissionRepository = *config.PermissionRepository
	}
	if config.ProductRepository != nil {
		ProductRepository = *config.ProductRepository
	}
	if config.ProductUserRepository != nil {
		ProductUserRepository = *config.ProductUserRepository
	}
	if config.OrgMembershipRepository != nil {
		OrgMembershipRepository = *config.OrgMembershipRepository
	}
	if config.TenantRepository != nil {
		TenantRepository = *config.TenantRepository
	}
	if config.UserRepository != nil {
		UserRepository = *config.UserRepository
	}
	if config.PlatformUserRepository != nil {
		PlatformTenantUserRepo = *config.PlatformUserRepository
	}
	if config.JWTHelper != nil {
		JWTHelper = *config.JWTHelper
	}
	if config.SessionService != nil {
		SessionService = *config.SessionService
	}
	if config.AfterInit != nil {
		config.AfterInit()
	}
	exitCode := m.Run()
	if exitCode == 0 && config.CheckAfterRun != nil {
		if err := config.CheckAfterRun(); err != nil {
			fmt.Fprintln(os.Stderr, "FAIL:", err)
			exitCode = 1
		}
	}
	if config.AfterRun != nil {
		config.AfterRun()
	}
	if teardown != nil {
		teardown()
	}
	os.Exit(exitCode)
}
