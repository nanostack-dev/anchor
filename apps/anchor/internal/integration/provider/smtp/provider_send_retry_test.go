//nolint:testpackage // sets the unexported retry delay.
package smtp

import (
	"bufio"
	"cmp"
	"net"
	"net/textproto"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"anchor/internal/domain/integration"
	"anchor/internal/integration/provider"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeSMTPServer answers each connection's AUTH with the next reply in
// authReplies (the last one repeats) and accepts the message after a 235.
// resets maps a connection number (from 1) to the step at which the server
// resets that connection instead of answering: a command verb ("AUTH",
// "RCPT", "QUIT") or "EOD" for the reply to the end of the message data.
// rcptReplies overrides the RCPT TO reply per connection number.
type fakeSMTPServer struct {
	listener    net.Listener
	conns       atomic.Int32
	authReplies []string
	resets      map[int]string
	rcptReplies map[int]string
	delivered   atomic.Int32
	// message holds the DATA lines; read it after delivered has counted them.
	message strings.Builder
	wg      sync.WaitGroup
	// dropOnQuit closes the connection on QUIT without the 221 reply, like a
	// relay that resets the connection after accepting the message.
	dropOnQuit bool
}

func newFakeSMTPServer(t *testing.T, authReplies ...string) *fakeSMTPServer {
	t.Helper()
	return newResettingSMTPServer(t, nil, authReplies...)
}

func newResettingSMTPServer(t *testing.T, resets map[int]string, authReplies ...string) *fakeSMTPServer {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	s := &fakeSMTPServer{listener: l, authReplies: authReplies, resets: resets}
	s.wg.Go(func() {
		for {
			c, acceptErr := l.Accept()
			if acceptErr != nil {
				return
			}
			n := int(s.conns.Add(1))
			s.wg.Go(func() { s.serve(c, n) })
		}
	})
	t.Cleanup(func() {
		_ = l.Close()
		s.wg.Wait()
	})
	return s
}

func (s *fakeSMTPServer) serve(c net.Conn, n int) {
	defer func() { _ = c.Close() }()
	r := bufio.NewReader(c)
	w := func(line string) { _, _ = c.Write([]byte(line + "\r\n")) }
	// resetAt closes the connection with a TCP RST when step is this
	// connection's reset step, as Proton's relay does.
	resetAt := func(step string) bool {
		if s.resets[n] != step {
			return false
		}
		if tcp, ok := c.(*net.TCPConn); ok {
			_ = tcp.SetLinger(0)
		}
		return true
	}
	w("220 fake ESMTP")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		cmd := strings.ToUpper(strings.TrimSpace(line))
		if verb, _, _ := strings.Cut(cmd, " "); resetAt(strings.TrimSuffix(verb, ":")) {
			return
		}
		switch {
		case strings.HasPrefix(cmd, "EHLO"):
			w("250-fake")
			w("250 AUTH PLAIN")
		case strings.HasPrefix(cmd, "AUTH"):
			w(s.authReplies[min(n, len(s.authReplies))-1])
		case strings.HasPrefix(cmd, "MAIL"):
			w("250 OK")
		case strings.HasPrefix(cmd, "RCPT"):
			w(cmp.Or(s.rcptReplies[n], "250 OK"))
		case cmd == "DATA":
			w("354 go ahead")
			for {
				l, readErr := r.ReadString('\n')
				if readErr != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
				s.message.WriteString(l)
			}
			s.delivered.Add(1)
			if resetAt("EOD") {
				return
			}
			w("250 queued")
		case cmd == "QUIT":
			if !s.dropOnQuit {
				w("221 bye")
			}
			return
		default:
			w("500 unknown")
		}
	}
}

func sendThroughFake(t *testing.T, s *fakeSMTPServer) error {
	t.Helper()
	sendRetryDelay = 0
	host, portStr, err := net.SplitHostPort(s.listener.Addr().String())
	require.NoError(t, err)
	port, err := strconv.Atoi(portStr)
	require.NoError(t, err)
	p := newLoopbackTestProvider(t)
	cfg := Config{
		Host: host, Port: port, Username: "u", Password: "p",
		FromAddress: "from@example.com", Encryption: EncryptionNone, AuthMethod: AuthMethodPlain,
		ReplyTo: "support@example.com",
	}
	return p.Send(t.Context(), &integration.Instance{ConfigJSON: mustMarshalConfig(t, cfg)}, provider.OutboundMessage{
		To:      []provider.Address{{Email: "to@example.com"}},
		Subject: "hi",
		Text:    "hello",
	})
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendRetriesTransientAuthReplyOnce(t *testing.T) {
	s := newFakeSMTPServer(t, "454 4.7.0 Temporary authentication failure", "235 ok")
	require.NoError(t, sendThroughFake(t, s))
	assert.Equal(t, int32(2), s.conns.Load())
	assert.Equal(t, int32(1), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendGivesUpAfterSecondTransientAuthReply(t *testing.T) {
	s := newFakeSMTPServer(t, "454 4.7.0 Temporary authentication failure")
	err := sendThroughFake(t, s)
	require.Error(t, err)
	var protoErr *textproto.Error
	require.ErrorAs(t, err, &protoErr)
	assert.Equal(t, 454, protoErr.Code)
	assert.Contains(t, err.Error(), "smtp auth:")
	assert.Equal(t, int32(2), s.conns.Load())
	assert.Equal(t, int32(0), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendDoesNotRetryPermanentAuthReply(t *testing.T) {
	s := newFakeSMTPServer(t, "535 5.7.8 Authentication credentials invalid")
	err := sendThroughFake(t, s)
	require.Error(t, err)
	var protoErr *textproto.Error
	require.ErrorAs(t, err, &protoErr)
	assert.Equal(t, 535, protoErr.Code)
	assert.Equal(t, int32(1), s.conns.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendRetriesConnectionResetBeforeAcceptance(t *testing.T) {
	for _, step := range []string{"EHLO", "AUTH", "MAIL", "RCPT", "DATA"} {
		t.Run(step, func(t *testing.T) {
			s := newResettingSMTPServer(t, map[int]string{1: step}, "235 ok")
			require.NoError(t, sendThroughFake(t, s))
			assert.Equal(t, int32(2), s.conns.Load())
			assert.Equal(t, int32(1), s.delivered.Load())
		})
	}
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendGivesUpAfterSecondConnectionReset(t *testing.T) {
	s := newResettingSMTPServer(t, map[int]string{1: "RCPT", 2: "RCPT"}, "235 ok")
	err := sendThroughFake(t, s)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "smtp RCPT TO to@example.com")
	assert.Equal(t, int32(2), s.conns.Load())
	assert.Equal(t, int32(0), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendDoesNotRetryResetOnEndOfDataReply(t *testing.T) {
	s := newResettingSMTPServer(t, map[int]string{1: "EOD"}, "235 ok")
	err := sendThroughFake(t, s)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "smtp DATA close:")
	assert.Equal(t, int32(1), s.conns.Load(), "the relay may have accepted the message, so it is not sent again")
	assert.Equal(t, int32(1), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendSucceedsWhenQuitFailsAfterAcceptance(t *testing.T) {
	s := newResettingSMTPServer(t, map[int]string{1: "QUIT"}, "235 ok")
	require.NoError(t, sendThroughFake(t, s))
	assert.Equal(t, int32(1), s.conns.Load())
	assert.Equal(t, int32(1), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendRetriesTransientRcptReplyOnce(t *testing.T) {
	s := newFakeSMTPServer(t, "235 ok")
	s.rcptReplies = map[int]string{1: "451 4.3.0 Try again later"}
	require.NoError(t, sendThroughFake(t, s))
	assert.Equal(t, int32(2), s.conns.Load())
	assert.Equal(t, int32(1), s.delivered.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendDoesNotRetryPermanentRcptReply(t *testing.T) {
	s := newFakeSMTPServer(t, "235 ok")
	s.rcptReplies = map[int]string{1: "550 5.1.1 No such user"}
	err := sendThroughFake(t, s)
	require.ErrorIs(t, err, provider.ErrMessageRejected)
	assert.Equal(t, int32(1), s.conns.Load())
}

//nolint:paralleltest // mutates the package-level retry delay.
func TestSendSucceedsWhenQuitFailsAfterAcceptedMessage(t *testing.T) {
	s := newFakeSMTPServer(t, "235 ok")
	s.dropOnQuit = true
	require.NoError(t, sendThroughFake(t, s))
	assert.Equal(t, int32(1), s.conns.Load())
	assert.Equal(t, int32(1), s.delivered.Load())
}
