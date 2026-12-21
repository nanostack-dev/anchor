package suspension_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"anchor/internal/domain/suspension"
)

func TestNewRecordKeepsTheStampPostgreSQLStores(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, time.December, 21, 3, 48, 10, 912098472, time.UTC)

	record := suspension.NewRecord(suspension.SubjectOrganization, suspension.ChangeInput{}, now)

	assert.Equal(t, time.Date(2026, time.December, 21, 3, 48, 10, 912098000, time.UTC), record.CreatedAt)
}
