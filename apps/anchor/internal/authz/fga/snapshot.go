package fga

import (
	"context"
	"strings"

	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
)

// Snapshot is a Reader over tuples already read from a store: it answers a
// filter as the store did when they were read, without asking it again.
type Snapshot struct {
	all      []Tuple
	byObject map[string]functional.Seq[Tuple]
}

func NewSnapshot(tuples []Tuple) Snapshot {
	return Snapshot{
		all:      tuples,
		byObject: functional.Slice(tuples).GroupBy(func(t Tuple) string { return t.Object }),
	}
}

func (s Snapshot) Read(_ context.Context, filter Filter) ([]Tuple, error) {
	tuples := functional.Slice(s.all)
	typeOnly := strings.HasSuffix(filter.Object, ":")
	if filter.Object != "" && !typeOnly {
		tuples = s.byObject[filter.Object]
	}
	return tuples.Filter(func(t Tuple) bool {
		return (!typeOnly || strings.HasPrefix(t.Object, filter.Object)) &&
			(filter.Relation == "" || t.Relation == filter.Relation) &&
			(filter.User == "" || t.User == filter.User)
	}), nil
}
