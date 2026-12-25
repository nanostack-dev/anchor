//nolint:testpackage // reads the resolved config and the fake relay of this package.
package smtp

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResolveConfigFillsDefaults(t *testing.T) {
	t.Parallel()

	for name, password := range map[string]string{
		"without a password":        "",
		"with a plaintext password": "secret",
	} {
		t.Run("A stored config "+name+" gets the default port, encryption and method", func(t *testing.T) {
			t.Parallel()

			resolved, err := newTestProvider(t).resolveConfig(mustMarshalConfig(t, Config{
				Host: "smtp.example.com", Username: "u", Password: password, FromAddress: "from@example.com",
			}))

			require.NoError(t, err)
			assert.Equal(t, defaultPort, resolved.Port)
			assert.Equal(t, EncryptionStartTLS, resolved.Encryption)
			assert.Equal(t, AuthMethodPlain, resolved.AuthMethod)
		})
	}
}

//nolint:paralleltest // sendThroughFake mutates the package-level retry delay.
func TestSendUsesTheConfiguredReplyTo(t *testing.T) {
	t.Run("The message names the integration's reply-to address", func(t *testing.T) {
		s := newFakeSMTPServer(t, "235 ok")

		require.NoError(t, sendThroughFake(t, s))

		require.EqualValues(t, 1, s.delivered.Load())
		assert.Contains(t, s.message.String(), "Reply-To: <support@example.com>\r\n")
	})
}
