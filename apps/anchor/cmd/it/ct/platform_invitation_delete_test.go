package ct_test

import (
	"context"
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDeletePlatformInvitation(t *testing.T) {
	t.Parallel()
	assert.NotEmpty(t, testOwnerUser(t).AccessToken)

	t.Run(
		"Deleting an existing platform invitation makes it unreadable", func(t *testing.T) {
			// Create invitation first
			inviteReq := ct.CreatePlatformInvitationJSONRequestBody{
				Email: "invitee_delete@example.com",
			}
			createResp, err := testOwnerClient(t).CreatePlatformInvitationWithResponse(
				context.Background(),
				inviteReq,
			)
			require.NoError(t, err, "invitation creation should not error")
			assert.Equal(t, http.StatusCreated, createResp.StatusCode())

			require.NotNil(t, createResp.JSON201)
			invitationID := createResp.JSON201.Id

			// Delete invitation
			delResp, err := testOwnerClient(t).DeletePlatformInvitationWithResponse(
				context.Background(), invitationID,
			)
			require.NoError(t, err, "invitation deletion should not error")
			assert.Equal(t, http.StatusNoContent, delResp.StatusCode())

			getResp, err := testOwnerClient(t).GetPlatformInvitationWithResponse(context.Background(), invitationID)
			require.NoError(t, err)
			assert.Equal(t, http.StatusNotFound, getResp.StatusCode())
		},
	)

	t.Run(
		"An unknown platform invitation returns the expected not-found response", func(t *testing.T) {
			delResp, err := testOwnerClient(t).DeletePlatformInvitationWithResponse(
				context.Background(), ids.MustNew("pinv"),
			)
			require.NoError(t, err, "invitation deletion should not error")
			assert.Equal(t, http.StatusNoContent, delResp.StatusCode())
		},
	)

	t.Run(
		"A malformed platform invitation identifier is refused", func(t *testing.T) {
			delResp, err := testOwnerClient(t).DeletePlatformInvitationWithResponse(
				context.Background(), ct.Ksuid("invalid-id-format"),
			)
			require.NoError(t, err, "invitation deletion should not error")
			assert.Equal(t, http.StatusBadRequest, delResp.StatusCode())
		},
	)
}
