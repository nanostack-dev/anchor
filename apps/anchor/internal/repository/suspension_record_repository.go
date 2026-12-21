package repository

import (
	"context"
	"database/sql"

	"github.com/nanostack-dev/nanostack-framework/db/postgres"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"

	"anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/db/gen/anchor/public/table"
	"anchor/internal/domain/suspension"
)

// SuspensionRecordRepository appends and reads the suspension records of
// product users and organizations. Records are never updated.
type SuspensionRecordRepository interface {
	// Append writes the record. Call it in the transaction that changes the
	// subject's status.
	Append(ctx context.Context, record suspension.Record) error
	// LatestSuspensions returns, for each listed subject that has one, the
	// suspension its latest suspend record puts in force, in one statement.
	// Ask only for suspended subjects: the record of an earlier, lifted
	// suspension is returned too.
	LatestSuspensions(
		ctx context.Context, productID string, subjectType suspension.SubjectType, subjectIDs []string,
	) (map[string]suspension.Suspension, error)
}

type suspensionRecordRepository struct {
	db *sql.DB
}

func NewSuspensionRecordRepository(db *sql.DB) SuspensionRecordRepository {
	return &suspensionRecordRepository{db: db}
}

func (r *suspensionRecordRepository) Append(ctx context.Context, record suspension.Record) error {
	stmt := table.SuspensionRecords.INSERT(table.SuspensionRecords.AllColumns).MODEL(model.SuspensionRecords{
		ID:                  record.ID,
		ProductID:           record.ProductID,
		SubjectType:         string(record.SubjectType),
		SubjectID:           record.SubjectID,
		Action:              string(record.Action),
		Reason:              record.Reason,
		ActorPlatformUserID: record.ActorPlatformUserID,
		ActorEmail:          record.ActorEmail,
		CreatedAt:           record.CreatedAt,
	})
	return transactor.Exec(ctx, r.db, stmt).Err()
}

func (r *suspensionRecordRepository) LatestSuspensions(
	ctx context.Context, productID string, subjectType suspension.SubjectType, subjectIDs []string,
) (map[string]suspension.Suspension, error) {
	latest := make(map[string]suspension.Suspension, len(subjectIDs))
	if len(subjectIDs) == 0 {
		return latest, nil
	}
	ids := make([]postgres.Expression, len(subjectIDs))
	for i, id := range subjectIDs {
		ids[i] = postgres.String(id)
	}
	records := table.SuspensionRecords
	// DISTINCT ON keeps the first row of each subject in the order below: its
	// latest suspend record, read from idx_suspension_records_subject.
	stmt := records.SELECT(records.AllColumns).
		DISTINCT(records.SubjectID).
		FROM(records).
		WHERE(records.ProductID.EQ(postgres.String(productID)).
			AND(records.SubjectType.EQ(postgres.String(string(subjectType)))).
			AND(records.SubjectID.IN(ids...)).
			AND(records.Action.EQ(postgres.String(string(suspension.ActionSuspend))))).
		ORDER_BY(records.SubjectID.ASC(), records.CreatedAt.DESC(), records.ID.DESC())

	rows, err := transactor.Query[[]model.SuspensionRecords](ctx, r.db, stmt).Value()
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		latest[row.SubjectID] = suspension.Suspension{
			Reason:      row.Reason,
			ActorEmail:  row.ActorEmail,
			SuspendedAt: row.CreatedAt,
		}
	}
	return latest, nil
}
