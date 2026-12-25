package repository

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/db/gen/anchor/public/table"
	"anchor/internal/domain/integration"
	"anchor/internal/mapper"

	"github.com/nanostack-dev/nanostack-framework/db/nanorepo"
	"github.com/nanostack-dev/nanostack-framework/db/postgres"
)

func _() {
	nanorepo.Implement[IntegrationInstanceRepository, integrationInstanceRepositoryImpl](
		table.IntegrationInstances, nanorepo.NoMapper[model.IntegrationInstances],
	)
}

// integrationInstanceUpdateColumns leaves the webhook secret out when it is
// blank: the mapper reads a stored secret it cannot decrypt as blank, and an
// update of another field must not erase it. A nil secret clears the column.
func integrationInstanceUpdateColumns(instance integration.Instance) postgres.ColumnList {
	columns := integrationInstancesUpdatableColumns().Except(
		table.IntegrationInstances.ID,
		table.IntegrationInstances.PlatformTenantID,
		table.IntegrationInstances.ProductID,
		table.IntegrationInstances.ProviderType,
	)
	if instance.WebhookSecret != nil && *instance.WebhookSecret == "" {
		return columns.Except(table.IntegrationInstances.WebhookSecret)
	}
	return columns
}

func integrationInstancesUpdatableColumns() postgres.ColumnList {
	return table.IntegrationInstances.AllColumns.Except(
		table.IntegrationInstances.CreatedAt, table.IntegrationInstances.UpdatedAt,
	)
}

type IntegrationInstanceRepository interface {
	FindByID(
		ctx context.Context, tenantID string, id string,
	) (functional.Option[integration.Instance], error)
	// FindByIDInternal looks up an instance by its globally-unique ID without
	// tenant scoping. Reserved for trusted system-internal paths (e.g. async
	// queue workers, webhook ingress) where no authenticated tenant context
	// exists. Must NOT be used from tenant-facing API handlers.
	FindByIDInternal(
		ctx context.Context, id string,
	) (functional.Option[integration.Instance], error)
	FindByProductAndProvider(
		ctx context.Context, tenantID string, productID string, providerType string,
	) (functional.Option[integration.Instance], error)
	// FindByProductAndProviderInternal looks up an instance by product_id and
	// provider_type without tenant scoping. Reserved for trusted system-internal
	// paths (e.g. webhook ingress) where no authenticated tenant context exists.
	// Must NOT be used from tenant-facing API handlers.
	FindByProductAndProviderInternal(
		ctx context.Context, productID string, providerType string,
	) (functional.Option[integration.Instance], error)
	ListByProduct(
		ctx context.Context, tenantID string, productID string,
	) ([]integration.Instance, error)
	// ListByProviderInternal lists instances by provider_type without tenant scoping.
	// Reserved for trusted system-internal paths such as workers and schedulers.
	ListByProviderInternal(
		ctx context.Context, providerType string,
	) ([]integration.Instance, error)
	Create(
		ctx context.Context, instance integration.Instance,
	) (integration.Instance, error)
	Update(
		ctx context.Context, tenantID string, instance integration.Instance,
	) (integration.Instance, error)
	// UpdateOptional is Update for a caller that already expects the row might
	// be gone by the time the write lands (e.g. a concurrent tenant delete
	// racing a background verification pass). A zero-row UPDATE ... RETURNING
	// comes back as an absent Option rather than an error to catch — ask
	// result.IsPresent() instead of matching a driver sentinel.
	UpdateOptional(
		ctx context.Context, tenantID string, instance integration.Instance,
	) (functional.Option[integration.Instance], error)
	// ApplyVerificationResult updates only status, last_error and updated_at
	// when the row is still enabled, CONFIGURING, and unchanged since
	// expectedUpdatedAt. Prevents a stale verification run from activating a
	// disabled instance or overwriting a newer config across replicas.
	ApplyVerificationResult(
		ctx context.Context,
		tenantID string,
		id string,
		expectedUpdatedAt time.Time,
		status integration.Status,
		lastError *string,
	) (functional.Option[integration.Instance], error)
	DeleteByTenantAndProductAndID(
		ctx context.Context, platformTenantID string, productID string, id string,
	) error
}

type integrationInstanceRepositoryImpl struct {
	integrationInstancesBase

	db     *sql.DB
	mapper *mapper.IntegrationInstanceMapper
	logger *slog.Logger
}

func NewIntegrationInstanceRepository(
	db *sql.DB, m *mapper.IntegrationInstanceMapper, logger *slog.Logger,
) IntegrationInstanceRepository {
	return &integrationInstanceRepositoryImpl{
		integrationInstancesBase: newIntegrationInstancesBase(db),
		db:                       db,
		mapper:                   m,
		logger:                   logger.With(slog.String("component", "integration_instance_repository")),
	}
}

func (r *integrationInstanceRepositoryImpl) FindByID(
	ctx context.Context, tenantID string, id string,
) (functional.Option[integration.Instance], error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.ID.EQ(postgres.String(id)).AND(
			table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)),
		),
	).LIMIT(1)

	return transactor.QueryOptionalMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	)
}

func (r *integrationInstanceRepositoryImpl) FindByIDInternal(
	ctx context.Context, id string,
) (functional.Option[integration.Instance], error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.ID.EQ(postgres.String(id)),
	).LIMIT(1)

	return transactor.QueryOptionalMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	)
}

func (r *integrationInstanceRepositoryImpl) FindByProductAndProvider(
	ctx context.Context, tenantID string, productID string, providerType string,
) (functional.Option[integration.Instance], error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)).AND(
			table.IntegrationInstances.ProductID.EQ(postgres.String(productID)),
		).AND(
			table.IntegrationInstances.ProviderType.EQ(postgres.String(providerType)),
		),
	).LIMIT(1)

	return transactor.QueryOptionalMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	)
}

func (r *integrationInstanceRepositoryImpl) FindByProductAndProviderInternal(
	ctx context.Context, productID string, providerType string,
) (functional.Option[integration.Instance], error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.ProductID.EQ(postgres.String(productID)).AND(
			table.IntegrationInstances.ProviderType.EQ(postgres.String(providerType)),
		),
	).LIMIT(1)

	return transactor.QueryOptionalMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	)
}

func (r *integrationInstanceRepositoryImpl) ListByProduct(
	ctx context.Context, tenantID string, productID string,
) ([]integration.Instance, error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)).AND(
			table.IntegrationInstances.ProductID.EQ(postgres.String(productID)),
		),
	).ORDER_BY(
		table.IntegrationInstances.CreatedAt.DESC(),
	)

	return transactor.QueryMapSlice(ctx, r.db, stmt, r.mapper.ToDomain).Value()
}

func (r *integrationInstanceRepositoryImpl) ListByProviderInternal(
	ctx context.Context,
	providerType string,
) ([]integration.Instance, error) {
	stmt := table.IntegrationInstances.SELECT(
		table.IntegrationInstances.AllColumns,
	).FROM(
		table.IntegrationInstances,
	).WHERE(
		table.IntegrationInstances.ProviderType.EQ(postgres.String(providerType)),
	).ORDER_BY(
		table.IntegrationInstances.CreatedAt.DESC(),
	)

	return transactor.QueryMapSlice(ctx, r.db, stmt, r.mapper.ToDomain).Value()
}

const integrationInstanceProviderUniqueConstraint = "integration_instances_product_id_provider_type_key"

// ErrIntegrationInstanceExists is returned by Create when the product already
// has an instance of that provider: the unique constraint settles the race the
// service pre-check cannot.
var ErrIntegrationInstanceExists = errors.New("integration instance already exists for product and provider")

func (r *integrationInstanceRepositoryImpl) Create(
	ctx context.Context, instance integration.Instance,
) (integration.Instance, error) {
	entity := r.mapper.ToEntity(instance)

	stmt := table.IntegrationInstances.INSERT(
		integrationInstancesUpdatableColumns(),
	).MODEL(entity).RETURNING(table.IntegrationInstances.AllColumns)

	return transactor.QueryMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	).OnUnique(ErrIntegrationInstanceExists, integrationInstanceProviderUniqueConstraint).Value()
}

func (r *integrationInstanceRepositoryImpl) Update(
	ctx context.Context, tenantID string, instance integration.Instance,
) (integration.Instance, error) {
	instance.UpdatedAt = time.Now()
	entity := r.mapper.ToEntity(instance)

	stmt := table.IntegrationInstances.UPDATE(
		integrationInstanceUpdateColumns(instance),
	).MODEL(entity).WHERE(
		table.IntegrationInstances.ID.EQ(postgres.String(instance.ID)).AND(
			table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)),
		),
	).RETURNING(table.IntegrationInstances.AllColumns)

	return transactor.QueryMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	).Value()
}

func (r *integrationInstanceRepositoryImpl) UpdateOptional(
	ctx context.Context, tenantID string, instance integration.Instance,
) (functional.Option[integration.Instance], error) {
	instance.UpdatedAt = time.Now()
	entity := r.mapper.ToEntity(instance)

	stmt := table.IntegrationInstances.UPDATE(
		integrationInstanceUpdateColumns(instance),
	).MODEL(entity).WHERE(
		table.IntegrationInstances.ID.EQ(postgres.String(instance.ID)).AND(
			table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)),
		),
	).RETURNING(table.IntegrationInstances.AllColumns)

	return transactor.QueryOptionalMap(ctx, r.db, stmt, r.mapper.ToDomain)
}

func (r *integrationInstanceRepositoryImpl) ApplyVerificationResult(
	ctx context.Context,
	tenantID string,
	id string,
	expectedUpdatedAt time.Time,
	status integration.Status,
	lastError *string,
) (functional.Option[integration.Instance], error) {
	now := time.Now()
	lastErrExpr := postgres.NULL
	if lastError != nil {
		lastErrExpr = postgres.String(*lastError)
	}

	stmt := table.IntegrationInstances.UPDATE(
		table.IntegrationInstances.Status,
		table.IntegrationInstances.LastError,
		table.IntegrationInstances.UpdatedAt,
	).SET(
		postgres.String(string(status)),
		lastErrExpr,
		postgres.TimestampzT(now),
	).WHERE(
		table.IntegrationInstances.ID.EQ(postgres.String(id)).AND(
			table.IntegrationInstances.PlatformTenantID.EQ(postgres.String(tenantID)),
		).AND(
			table.IntegrationInstances.Status.EQ(postgres.String(string(integration.StatusConfiguring))),
		).AND(
			table.IntegrationInstances.IsEnabled.IS_TRUE(),
		).AND(
			table.IntegrationInstances.UpdatedAt.EQ(postgres.TimestampzT(expectedUpdatedAt)),
		),
	).RETURNING(table.IntegrationInstances.AllColumns)

	return transactor.QueryOptionalMap(ctx, r.db, stmt, r.mapper.ToDomain)
}
