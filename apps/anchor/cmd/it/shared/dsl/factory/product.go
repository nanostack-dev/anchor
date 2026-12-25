package dslfactory

import (
	"context"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/stretchr/testify/require"

	itshared "anchor/cmd/it/shared"
	"anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/db/gen/anchor/public/table"
	"anchor/internal/domain/product"
	"anchor/internal/mapper"
	"anchor/internal/service"
)

type ProductResult struct {
	ID string
}

func CreateProductWithDefaultPermissions(
	t require.TestingT,
	tenantID string,
) *ProductResult {
	require.NotNil(t, itshared.ProductRepository, "product repository is not available in test setup")
	require.NotNil(t, itshared.SQLDB, "database is not available in test setup")

	prod := product.Product{
		PlatformTenantID: tenantID,
		Name:             "Test Product " + itshared.Faker.UUID().V4(),
		Description:      "Test product for integration tests",
		CreatedAt:        time.Now(),
		UpdatedAt:        time.Now(),
	}
	prod.GenerateID()

	createdProduct, err := itshared.ProductRepository.Create(context.Background(), prod)
	require.NoError(t, err)

	// One statement, as one commit per permission was a sixth of the suite's queries.
	permissions := mapper.NewProductPermissionMapper()
	rows := make([]model.ProductPermissions, 0)
	for _, perm := range service.GeneratePermissions() {
		perm.ProductID = createdProduct.ID
		rows = append(rows, permissions.ToEntity(perm))
	}
	require.NoError(t, transactor.Exec(context.Background(), itshared.SQLDB,
		table.ProductPermissions.INSERT(
			table.ProductPermissions.ProductID,
			table.ProductPermissions.Name,
			table.ProductPermissions.Description,
		).MODELS(rows),
	).Err())

	return &ProductResult{ID: createdProduct.ID}
}
