package events

import (
	"context"
	"log/slog"
	"slices"
	"time"

	"anchor/internal/security/encryption"

	"github.com/nanostack-dev/nanostack-framework/pkg/secrets"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"
)

const cipherContext = "product-event-endpoint"

type DeliveryTarget struct {
	URL    string
	Secret string
	Events []string
	// ConsecutiveFailedCalls and LastFailedAt are the endpoint's failure
	// streak when the worker read it. LastFailedAt is zero while it is not
	// failing.
	ConsecutiveFailedCalls int32
	LastFailedAt           time.Time
}

func (t DeliveryTarget) Allows(eventType Type) bool {
	return slices.Contains(t.Events, string(eventType))
}

type EndpointService interface {
	Upsert(ctx context.Context, input UpsertEndpointInput) (Endpoint, error)
	Get(ctx context.Context, tenantID, productID string) (Endpoint, bool, error)
	Clear(ctx context.Context, tenantID, productID string) error
	DeliveryTarget(ctx context.Context, productID string) (DeliveryTarget, bool, error)
	Catalog() Catalog
}

type endpointService struct {
	repo     EndpointRepository
	catalog  Catalog
	cipher   *secrets.VersionedCipher
	urlRules EndpointURLRules
	logger   *slog.Logger
}

func NewEndpointService(
	repo EndpointRepository,
	catalog Catalog,
	enc *encryption.Service,
	urlRules EndpointURLRules,
	logger *slog.Logger,
) (EndpointService, error) {
	cipher, err := enc.NewCipher(cipherContext)
	if err != nil {
		return nil, err
	}
	return &endpointService{
		repo:     repo,
		catalog:  catalog,
		cipher:   cipher,
		urlRules: urlRules,
		logger:   logger.With(slog.String("component", "event_endpoint_service")),
	}, nil
}

func (s *endpointService) Catalog() Catalog {
	return s.catalog
}

func (s *endpointService) Upsert(ctx context.Context, input UpsertEndpointInput) (Endpoint, error) {
	if err := validate.ValidateStruct(input); err != nil {
		return Endpoint{}, err
	}
	if err := validateEndpointURL(input.URL, s.urlRules); err != nil {
		return Endpoint{}, err
	}
	for _, eventType := range input.Events {
		if !s.catalog.IsDeliverable(Type(eventType)) {
			return Endpoint{}, unknownTypeError(Type(eventType))
		}
	}

	secret, generated, err := s.resolveSigningSecret(ctx, input.TenantID, input.ProductID)
	if err != nil {
		return Endpoint{}, err
	}

	encrypted, err := s.cipher.EncryptString(secret)
	if err != nil {
		return Endpoint{}, err
	}

	eventsList := input.Events
	if eventsList == nil {
		eventsList = s.catalog.AllEventTypesStrings()
	}

	endpoint := Endpoint{
		ProductID:               input.ProductID,
		PlatformTenantID:        input.TenantID,
		URL:                     input.URL,
		SigningSecretEncrypted:  encrypted,
		SigningSecretObfuscated: secrets.Obfuscate(secret),
		Events:                  eventsList,
		AllEvents:               input.Events == nil,
		DeliveryStatus:          "never_attempted",
	}
	if generated {
		endpoint.SigningSecretClear = secret
	}
	if upsertErr := s.repo.Upsert(ctx, endpoint); upsertErr != nil {
		return Endpoint{}, upsertErr
	}
	s.logger.InfoContext(ctx, "event endpoint upserted", slog.String("product_id", input.ProductID))
	return endpoint, nil
}

func (s *endpointService) Get(ctx context.Context, tenantID, productID string) (Endpoint, bool, error) {
	found, err := s.repo.FindByProductIDInternal(ctx, productID)
	if err != nil {
		return Endpoint{}, false, err
	}
	if found.IsAbsent() {
		return Endpoint{}, false, nil
	}
	endpoint := found.Value()
	if endpoint.PlatformTenantID != tenantID {
		return Endpoint{}, false, nil
	}
	plaintext, err := s.cipher.DecryptString(endpoint.SigningSecretEncrypted)
	if err != nil {
		return Endpoint{}, false, err
	}
	endpoint.SigningSecretObfuscated = secrets.Obfuscate(plaintext)
	endpoint.Events = s.subscribedEvents(endpoint)
	return endpoint, true, nil
}

// subscribedEvents lists what the endpoint receives today.
func (s *endpointService) subscribedEvents(endpoint Endpoint) []string {
	if endpoint.AllEvents {
		return s.catalog.AllEventTypesStrings()
	}
	return endpoint.Events
}

func (s *endpointService) Clear(ctx context.Context, tenantID, productID string) error {
	return s.repo.DeleteByTenantAndProduct(ctx, tenantID, productID)
}

func (s *endpointService) resolveSigningSecret(
	ctx context.Context, tenantID, productID string,
) (string, bool, error) {
	found, err := s.repo.FindByProductIDInternal(ctx, productID)
	if err != nil {
		return "", false, err
	}
	if found.IsPresent() && found.Value().PlatformTenantID == tenantID {
		plaintext, decryptErr := s.cipher.DecryptString(found.Value().SigningSecretEncrypted)
		if decryptErr != nil {
			return "", false, decryptErr
		}
		return plaintext, false, nil
	}
	generated, genErr := NewSigningSecret()
	if genErr != nil {
		return "", false, genErr
	}
	return generated, true, nil
}

func (s *endpointService) DeliveryTarget(
	ctx context.Context, productID string,
) (DeliveryTarget, bool, error) {
	found, err := s.repo.FindByProductIDInternal(ctx, productID)
	if err != nil {
		return DeliveryTarget{}, false, err
	}
	if found.IsAbsent() {
		return DeliveryTarget{}, false, nil
	}
	endpoint := found.Value()
	secret, err := s.cipher.DecryptString(endpoint.SigningSecretEncrypted)
	if err != nil {
		return DeliveryTarget{}, false, err
	}
	return DeliveryTarget{
		URL:                    endpoint.URL,
		Secret:                 secret,
		Events:                 s.subscribedEvents(endpoint),
		ConsecutiveFailedCalls: endpoint.ConsecutiveFailedCalls,
		LastFailedAt:           endpoint.LastFailedAt,
	}, true, nil
}
