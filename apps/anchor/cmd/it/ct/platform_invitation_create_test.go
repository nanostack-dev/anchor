package ct_test

import (
	"context"
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCreatePlatformInvitation(t *testing.T) {
	t.Parallel()
	assert.NotEmpty(t, testOwnerUser(t).AccessToken)

	t.Run(
		"Creating an invitation for an already invited email is refused", func(t *testing.T) {
			// First invitation (should succeed)
			inviteReq := ct.CreatePlatformInvitationJSONRequestBody{
				Email: "invitee_duplicate@example.com",
			}
			resp, err := testOwnerClient(t).CreatePlatformInvitationWithResponse(
				context.Background(), inviteReq,
			)
			require.NoError(t, err, "first invitation should not error")
			assert.Equal(t, http.StatusCreated, resp.StatusCode())

			// Second invitation for same email (should fail)
			resp, err = testOwnerClient(t).CreatePlatformInvitationWithResponse(
				context.Background(), inviteReq,
			)
			require.NoError(t, err, "second invitation should not error")
			assert.Equal(t, http.StatusConflict, resp.StatusCode())
		},
	)
}
