package repository

// Measuring CI.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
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

// integrationEventToDomain is the stateless mapper that the generated base calls.
func integrationEventToDomain(row model.IntegrationEvents) integration.Event {
	return (&mapper.IntegrationEventMapper{}).ToDomain(row)
}

func _() {
	nanorepo.Implement[IntegrationEventRepository, integrationEventRepositoryImpl](
		table.IntegrationEvents, integrationEventToDomain,
	)
}

func integrationEventsUpdatableColumns() postgres.ColumnList {
	return table.IntegrationEvents.AllColumns.Except(
		table.IntegrationEvents.CreatedAt, table.IntegrationEvents.UpdatedAt,
	)
}

type IntegrationEventRepository interface {
	// CreateInternal inserts a new integration event. Reserved for trusted
	// system-internal paths (webhook ingress) where no authenticated tenant
	// context exists. Must NOT be called from tenant-facing API handlers.
	CreateInternal(
		ctx context.Context, event integration.Event,
	) (integration.Event, error)
	// FindByIDInternal looks up an event by its globally-unique ID without
	// tenant scoping. Reserved for trusted system-internal paths (e.g. async
	// queue workers) where no authenticated tenant context exists. Must NOT
	// be called from tenant-facing API handlers.
	FindByIDInternal(
		ctx context.Context, id string,
	) (functional.Option[integration.Event], error)
	// FindByIntegrationInstanceIDAndExternalEventIDInternal looks up an event
	// by instance ID and external event ID without tenant scoping. Reserved
	// for trusted system-internal paths (webhook ingress deduplication) where
	// no authenticated tenant context exists. Must NOT be called from
	// tenant-facing API handlers.
	FindByIntegrationInstanceIDAndExternalEventIDInternal(
		ctx context.Context, integrationInstanceID string, externalEventID string,
	) (functional.Option[integration.Event], error)
	// TransitionStatusInternal sets the event's status to `to`, and its error
	// to errMsg when errMsg is set, only while its current status is one of
	// from, and reports whether it did. A worker whose queue claim was reaped
	// therefore cannot move an event another attempt settled. No tenant
	// scoping: reserved for trusted system-internal paths (async queue
	// workers). Must NOT be called from tenant-facing API handlers.
	TransitionStatusInternal(
		ctx context.Context,
		id string,
		from []integration.EventStatus,
		to integration.EventStatus,
		errMsg *string,
	) (bool, error)
	// NamesAnyUserInternal reports whether a stored user.* event of the
	// instance carries one of userIDs as its data.id, counting only events
	// from the Clerk instance (envelope instance_id) of the newest stored
	// event. No tenant scoping: reserved for the reconcile worker.
	NamesAnyUserInternal(
		ctx context.Context, integrationInstanceID string, userIDs []string,
	) (bool, error)
	// FailStrandedInternal marks FAILED, with errMsg, up to limit PENDING or
	// PROCESSING events that no pending or processing job of queueName will
	// process any more, and returns them. It skips events whose row another
	// transaction holds. No tenant scoping: reserved for the integration
	// worker's sweep.
	FailStrandedInternal(
		ctx context.Context, queueName string, errMsg string, limit int,
	) ([]integration.Event, error)
}

type integrationEventRepositoryImpl struct {
	integrationEventsBase

	db     *sql.DB
	mapper *mapper.IntegrationEventMapper
	logger *slog.Logger
}

func NewIntegrationEventRepository(
	db *sql.DB, m *mapper.IntegrationEventMapper, logger *slog.Logger,
) IntegrationEventRepository {
	return &integrationEventRepositoryImpl{
		integrationEventsBase: newIntegrationEventsBase(db),
		db:                    db,
		mapper:                m,
		logger:                logger.With(slog.String("component", "integration_event_repository")),
	}
}

// integrationEventExternalIDUniqueConstraint is the UNIQUE
// (integration_instance_id, external_event_id) from 000005, the provider
// idempotency key. Postgres truncated its generated name to 63 bytes.
const integrationEventExternalIDUniqueConstraint = "integration_events_integration_instance_id_external_event_i_key"

// ErrIntegrationEventExists is returned by CreateInternal when the instance
// already stored an event with that external event ID. A provider retry that
// lands while the first delivery is still uncommitted passes the service's
// duplicate check, so the unique constraint is the race-free arbiter.
var ErrIntegrationEventExists = errors.New("integration event already exists for instance and external event id")

func (r *integrationEventRepositoryImpl) CreateInternal(
	ctx context.Context, event integration.Event,
) (integration.Event, error) {
	entity := r.mapper.ToEntity(event)

	stmt := table.IntegrationEvents.INSERT(
		integrationEventsUpdatableColumns(),
	).MODEL(entity).RETURNING(table.IntegrationEvents.AllColumns)

	return transactor.QueryMap(
		ctx, r.db, stmt, r.mapper.ToDomain,
	).OnUnique(ErrIntegrationEventExists, integrationEventExternalIDUniqueConstraint).Value()
}

func (r *integrationEventRepositoryImpl) TransitionStatusInternal(
	ctx context.Context,
	id string,
	from []integration.EventStatus,
	status integration.EventStatus,
	errMsg *string,
) (bool, error) {
	now := time.Now()

	// Build a partial entity for the columns we want to update.
	entity := model.IntegrationEvents{
		Status:    string(status),
		UpdatedAt: now,
	}

	// Always update status + updated_at.
	columns := postgres.ColumnList{
		table.IntegrationEvents.Status,
		table.IntegrationEvents.UpdatedAt,
	}

	if status == integration.EventStatusProcessed || status == integration.EventStatusFailed {
		entity.ProcessedAt = &now
		columns = append(columns, table.IntegrationEvents.ProcessedAt)
	}

	if errMsg != nil {
		entity.Error = errMsg
		columns = append(columns, table.IntegrationEvents.Error)
	}

	fromStatuses := make([]postgres.Expression, 0, len(from))
	for _, f := range from {
		fromStatuses = append(fromStatuses, postgres.String(string(f)))
	}

	stmt := table.IntegrationEvents.UPDATE(columns).MODEL(entity).WHERE(
		table.IntegrationEvents.ID.EQ(postgres.String(id)).
			AND(table.IntegrationEvents.Status.IN(fromStatuses...)),
	)

	changed, err := transactor.ExecAffected(ctx, r.db, stmt).Value()
	return changed > 0, err
}

// namesAnyUserSQL matches the listed IDs, passed as one JSON array, against
// the data.id of the instance's stored Clerk user events that came from the
// Clerk instance (the envelope's instance_id) of its newest stored event: the
// Clerk instance whose webhooks the integration receives now. Events of a
// Clerk instance the integration used before do not count, and neither does
// an event without an instance_id.
const namesAnyUserSQL = `
WITH current_clerk_instance AS (
    SELECT e.payload_json ->> 'instance_id' AS clerk_instance_id
    FROM integration_events e
    WHERE e.integration_instance_id = $1
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 1
)
SELECT EXISTS (
    SELECT 1
    FROM integration_events e
    JOIN current_clerk_instance c
      ON e.payload_json ->> 'instance_id' = c.clerk_instance_id
    JOIN jsonb_array_elements_text($2::jsonb) AS listed(id)
      ON listed.id = e.payload_json -> 'data' ->> 'id'
    WHERE e.integration_instance_id = $1
      AND e.event_type LIKE 'user.%'
)`

func (r *integrationEventRepositoryImpl) NamesAnyUserInternal(
	ctx context.Context, integrationInstanceID string, userIDs []string,
) (bool, error) {
	if len(userIDs) == 0 {
		return false, nil
	}
	ids, err := json.Marshal(userIDs)
	if err != nil {
		return false, fmt.Errorf("encode user ids: %w", err)
	}
	rows, err := transactor.Executor(ctx, r.db).QueryContext(ctx, namesAnyUserSQL, integrationInstanceID, ids)
	if err != nil {
		return false, err
	}
	defer func() { _ = rows.Close() }()

	var named bool
	if rows.Next() {
		if err = rows.Scan(&named); err != nil {
			return false, err
		}
	}
	return named, rows.Err()
}

// failStrandedSQL reads pgkit's jobs table: an integration queue job's payload
// is the JSON {"event_id": ...}. A job that is pending or processing will
// still settle its event, so only events without one are stranded.
const failStrandedSQL = `
UPDATE integration_events
SET status = 'FAILED', error = $3, processed_at = NOW(), updated_at = NOW()
WHERE status IN ('PENDING', 'PROCESSING')
  AND id IN (
    SELECT e.id
    FROM integration_events e
    WHERE e.status IN ('PENDING', 'PROCESSING')
      AND NOT EXISTS (
        SELECT 1
        FROM pgqueue_jobs j
        WHERE j.queue_name = $1
          AND j.status IN ('pending', 'processing')
          AND convert_from(j.payload, 'UTF8')::jsonb ->> 'event_id' = e.id
      )
    ORDER BY e.created_at
    LIMIT $2
    FOR UPDATE SKIP LOCKED
  )
RETURNING id, integration_instance_id, event_type`

func (r *integrationEventRepositoryImpl) FailStrandedInternal(
	ctx context.Context, queueName string, errMsg string, limit int,
) ([]integration.Event, error) {
	rows, err := transactor.Executor(ctx, r.db).QueryContext(ctx, failStrandedSQL, queueName, limit, errMsg)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	var failed []integration.Event
	for rows.Next() {
		var event integration.Event
		if scanErr := rows.Scan(&event.ID, &event.IntegrationInstanceID, &event.EventType); scanErr != nil {
			return nil, scanErr
		}
		event.Status = integration.EventStatusFailed
		failed = append(failed, event)
	}
	return failed, rows.Err()
}
