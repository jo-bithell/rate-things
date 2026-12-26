# Infrastructure

Terraform for the dev and prod environments, one state file per environment.

## Switching from the B1 plan to pay-per-use

**Status:** dev and prod both switched on 26 December 2026, and their B1 plans were
removed. The steps are kept for reference and for any new environment.

To see whether either environment has drifted from this config, run
`infra/scripts/preview.sh dev` or `prod`. It changes nothing.

The API used to run on an always-on B1 App Service plan because creating a Y1
(Consumption) plan failed on this subscription. Flex Consumption (`FC1`) is a
different plan with its own quota, so it may work where Y1 did not. The switch
runs both APIs side by side first, so the live site keeps working throughout.

Do all of this on **dev** first. Only repeat it on **prod** once dev has worked.

### 1. Check the region is offered

```sh
az functionapp list-flexconsumption-locations --query "[?name=='eastus2']" -o table
```

This shows that Azure offers Flex Consumption there. Step 2 is what shows
whether this subscription is allowed to create it.

### 2. Create the new API next to the old one

If the site has a custom domain, add it to `infra/envs/<env>.tfvars`:

```hcl
site_origins = ["https://example.com", "https://www.example.com"]
```

Then, in Cloud Shell (Bash):

```sh
infra/scripts/preview.sh dev        # optional: shows the plan, changes nothing
infra/scripts/add-flex-api.sh dev   # previews again, checks it, asks, then applies
```

`add-flex-api.sh` stops unless the plan only creates the Flex plan, its Function
App, a `flex-deployments` storage container and a Key Vault access policy. Resources
that exist but are missing from the state file are taken over as they are.
It ends by printing the two values that step 3 needs.

If Azure refuses to create the Flex plan or app, stop here. The existing site is
unaffected. Revert this change and apply to remove whatever was created.

### 3. Switch the site

In GitHub, under Settings > Environments > `<env>` > Environment variables, note
the current `FUNCTION_APP_NAME`, then set:

| Variable | Value |
| --- | --- |
| `FUNCTION_APP_NAME` | `terraform output -raw function_app_name` |
| `API_BASE_URL` | `terraform output -raw api_base_url` |

Run the "Deploy RateThings" workflow for that environment. Then check signing in,
opening a topic, adding a rating and uploading an image, on every domain the site
uses. A CORS error in the browser console means a domain is missing from
`site_origins`.

**To roll back:** put `FUNCTION_APP_NAME` back, delete `API_BASE_URL`, and run the
workflow again. Both APIs use the same database and images, so no data moves.

### 4. Remove the old API and drop to the Free tier

This is where the saving happens. Leave it a few days after step 3. Rolling back
after this means creating the B1 plan again.

`keep_legacy_api = false` and `static_web_app_sku = "Free"` must be set in
`infra/envs/<env>.tfvars`. Then:

```sh
infra/scripts/remove-old-api.sh dev
```

It checks that the published site really uses the new API, asks, removes the B1
plan, the old Function App and the link, and only then moves the site to the Free
tier, because that tier can't have a linked API. It stops if Terraform wants to do
anything else, and it can be run again if it stops part-way.

The Free tier allows two custom domains per site and has no SLA.

## Keeping the bill down

- `maximum_instance_count` caps how far the API can scale (default 5). It limits
  the damage from abuse but isn't a spending limit, so set a budget alert in
  Azure Cost Management as well.
