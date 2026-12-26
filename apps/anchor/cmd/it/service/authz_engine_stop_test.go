package service_test

import (
	"context"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/nano"
	"github.com/nanostack-dev/nanostack-framework/core/secret"
	"github.com/nanostack-dev/nanostack-framework/pg/nanopg"
	openfgav1 "github.com/openfga/api/proto/openfga/v1"
	"github.com/stretchr/testify/require"

	"anchor/internal/authz/engine"
)

// The App cancels every Runner at once, and the HTTP server answers the
// requests it holds after that: their permission checks still need OpenFGA.
func TestOpenFGAAnswersWhileTheOtherRunnersDrain(t *testing.T) {
	t.Parallel()
	port, err := strconv.Atoi(os.Getenv("POSTGRES_PORT"))
	require.NoError(t, err)
	provider := engine.New(nanopg.Config{
		Host: os.Getenv("POSTGRES_HOST"), Port: port, SSLMode: "disable",
		User: "anchor", Password: secret.New(os.Getenv("POSTGRES_PASSWORD")), DB: "anchor",
	}, TestDB, TestLogger)

	app := nano.NewApp("openfga-stop", nano.AppConfig{StartTimeout: 30 * time.Second, StopTimeout: 15 * time.Second})
	app.Manage("engine.Provider", provider)
	var lastRequest error
	app.OnRun("http", func(ctx context.Context) error {
		<-ctx.Done()
		// Long enough for a Runner that closes on cancel to have closed.
		time.Sleep(500 * time.Millisecond)
		lastRequest = listStores(context.WithoutCancel(ctx), provider)
		return nil
	})
	require.NoError(t, app.Start(t.Context()))
	require.Eventually(t, func() bool {
		_, getErr := provider.Get()
		return getErr == nil
	}, 30*time.Second, 50*time.Millisecond, "openfga never became ready")

	require.NoError(t, app.Stop(t.Context()))

	require.NoError(t, lastRequest, "a request of the drain found OpenFGA closed")
	require.Error(t, listStores(t.Context(), provider), "Stop closes OpenFGA")
}

func listStores(ctx context.Context, provider engine.Provider) error {
	openfga, err := provider.Get()
	if err != nil {
		return err
	}
	_, err = openfga.ListStores(ctx, &openfgav1.ListStoresRequest{})
	return err
}
