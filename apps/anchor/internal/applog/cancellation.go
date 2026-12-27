package applog

import (
	"context"
	"log/slog"

	"github.com/nanostack-dev/nanostack-framework/core/log"
)

// cancellationHandler lowers a line whose error is a cancellation to the level
// core/log's log.ErrorTo gives it: info when the client left and so cancelled
// the line's own context (log.ClientLeft), warn for any other cancellation or
// deadline. The caller went away, the service did not fail.
//
// log.ErrorTo already picks that level, but a call site that logs with
// logger.Error or logger.ErrorContext and log.Err(err) fixes the level at
// error. Two per-site fixes (anchor#320, anchor#334) left such sites behind,
// and a client that hung up logged at error in prod again
// (role assignment and member search, 2026-11-25T04:49:50Z). The handler
// applies the rule to every line, so a new site cannot miss it.
//
// It reads the error under log.KeyError on the record and on the logger's
// With attributes. Only the cancellation rule applies here: the 4xx and
// client-error rules stay with log.ErrorTo, because a raw site may log a
// fault it means to report.
type cancellationHandler struct {
	inner slog.Handler
	// cancellation is the cancellation the With attributes carry under
	// log.KeyError, or nil.
	cancellation error
}

func (h cancellationHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.inner.Enabled(ctx, level)
}

func (h cancellationHandler) Handle(ctx context.Context, r slog.Record) error {
	level := h.level(ctx, r)
	if level == r.Level {
		return h.inner.Handle(ctx, r)
	}
	if !h.inner.Enabled(ctx, level) {
		return nil
	}
	r.Level = level
	return h.inner.Handle(ctx, r)
}

// level is the level of r after the cancellation rule. It never raises one.
func (h cancellationHandler) level(ctx context.Context, r slog.Record) slog.Level {
	if r.Level != slog.LevelError && r.Level != slog.LevelWarn {
		return r.Level
	}
	err := h.cancellation
	if err == nil {
		err = recordCancellation(r)
	}
	switch {
	case err == nil:
		return r.Level
	case log.ClientLeft(ctx, err):
		return slog.LevelInfo
	default:
		return slog.LevelWarn
	}
}

func (h cancellationHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	err := h.cancellation
	for _, a := range attrs {
		if err == nil {
			err = cancellation(a)
		}
	}
	return cancellationHandler{inner: h.inner.WithAttrs(attrs), cancellation: err}
}

func (h cancellationHandler) WithGroup(name string) slog.Handler {
	return cancellationHandler{inner: h.inner.WithGroup(name), cancellation: h.cancellation}
}

// recordCancellation returns the cancellation r carries, or nil.
func recordCancellation(r slog.Record) error {
	var err error
	r.Attrs(func(a slog.Attr) bool {
		err = cancellation(a)
		return err == nil
	})
	return err
}

// cancellation returns the error of a when it is a cancellation or a deadline,
// or nil.
func cancellation(a slog.Attr) error {
	if a.Key != log.KeyError {
		return nil
	}
	if err, ok := a.Value.Resolve().Any().(error); ok && log.IsContextError(err) {
		return err
	}
	return nil
}
