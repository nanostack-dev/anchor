package service_test

import (
	"log/slog"
	"testing"

	"github.com/stretchr/testify/require"

	"anchor/internal/events"
	"anchor/internal/security/encryption"
)

// An event type that Anchor adds after an endpoint was saved reaches the
// endpoint only when it was saved for every event. Echopoint missed the
// deletion of its organizations for a month, because "all events" was stored
// as the list of that day.
func TestAnEndpointForEveryEventReceivesTheTypesAddedLater(t *testing.T) {
	enc, err := encryption.NewService(Components.CoreConfig)
	require.NoError(t, err)
	endpointsOf := func(t *testing.T, types ...events.Type) events.EndpointService {
		t.Helper()
		var definitions []events.Definition
		for _, eventType := range types {
			definitions = append(definitions, events.Definition{Type: eventType, Name: string(eventType)})
		}
		service, serviceErr := events.NewEndpointService(
			events.NewEndpointRepository(TestDB),
			events.NewCatalog([]events.Registration{events.RegisterInternal("Organizations", definitions...)}),
			enc, events.EndpointURLRules{}, slog.New(slog.DiscardHandler),
		)
		require.NoError(t, serviceErr)
		return service
	}

	for name, tc := range map[string]struct {
		saved    []string
		receives bool
	}{
		"saved without a list": {saved: nil, receives: true},
		"saved with a list":    {saved: []string{string(events.OrganizationCreated)}, receives: false},
	} {
		t.Run(name, func(t *testing.T) {
			owner := GivenATenantAndProduct(t)
			_, saveErr := endpointsOf(t, events.OrganizationCreated).Upsert(t.Context(), events.UpsertEndpointInput{
				TenantID:  owner.Tenant.ID,
				ProductID: owner.Product.ID,
				URL:       "https://example.com/hooks",
				Events:    tc.saved,
			})
			require.NoError(t, saveErr)

			later := endpointsOf(t, events.OrganizationCreated, events.OrganizationDeleted)

			target, found, readErr := later.DeliveryTarget(t.Context(), owner.Product.ID)
			require.NoError(t, readErr)
			require.True(t, found)
			require.True(t, target.Allows(events.OrganizationCreated))
			require.Equal(t, tc.receives, target.Allows(events.OrganizationDeleted))

			shown, found, readErr := later.Get(t.Context(), owner.Tenant.ID, owner.Product.ID)
			require.NoError(t, readErr)
			require.True(t, found)
			require.Equal(t, target.Events, shown.Events)
		})
	}
}
