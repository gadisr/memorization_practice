# Staging on the BlindfoldCubing droplet

Target https://staging.blindfoldcubing.com. The existing edge-nginx owns ports 80 and 443. A standalone Compose project bld-staging supplies bld-stage-web and bld-stage-api. No new database or listener. Both services use the external edge network. Only the API joins the PostgreSQL network. Production's main workflow, containers, credentials and checkout are unchanged.

Use the same PostgreSQL server **and database name**, with separate role and schema bld_staging. Staging creates empty tables such as bld_staging.users and bld_staging.sessions, plus its own bld_staging.alembic_version. No record copying or promotion. Shared capacity, backups and server access remain shared risks. Treat this as a trusted environment. Do not deploy untrusted branches or pull requests to this host.

## 1. Validate locally before touching the server

From the application repository root with Docker running, use a clean trusted tree. Review the release diff and ensure all intended files including migrations have been committed. The deployment takes only committed files.

```bash
STAGE_REV=example docker compose --env-file ops/staging/staging.env.example -f docker-compose.staging.yml config --quiet
bash ops/staging/test-isolation.sh
```

The second command builds the staging API image, creates a temporary isolated PostgreSQL 15 cluster, checks refusal of public search path and production read grants, runs migrations twice and checks both sets of tables. It never uses your DATABASE_URL. Require this test to pass before first deployment.

## 2. Prepare the server and database once

Use the reviewed ci/develop-staging branch for the one-time setup before its first merge into develop. Set up the clone before enabling the deploy job. The server deploy user needs GitHub read access and Docker Compose v2 with --wait, bash, flock, Python 3 and tar.

```bash
sudo install -d -m 700 -o "$USER" /etc/bld-staging /opt/bld-staging
git clone git@github.com:gadisr/memorization_practice.git /opt/bld-staging
cd /opt/bld-staging
git switch --track origin/ci/develop-staging
install -m 600 ops/staging/staging.env.example /etc/bld-staging/staging.env
docker network inspect edge --format '{{.Name}}'
```

Verify a current production backup and the database name with a DBA. Use a direct PostgreSQL endpoint, without a transaction-pooling proxy. Review the script, then use an admin psql connection to the correct database. Use a secure password prompt or configured psql service. Do not put a password in shell history.

```bash
psql -X -d "service=blindfold_admin" -c 'SELECT current_database(), current_user, current_schema()'
psql -X -d "service=blindfold_admin" -f ops/staging/bootstrap.sql
```

Replace the example service with your own connection. The script creates only a new restricted login and schema, prompts for a unique password and grants database connection. Existing names cause failure. Do not rerun or give the app an admin login. Verify the production role cannot resolve staging tables by default. Check inherited PUBLIC privileges including functions, role grants and future default grants with the DBA. Some older clusters grant CREATE on public to everyone. The startup guard refuses broad rights. Do not drop objects or change production grants automatically. Resolve excessive grants with the DBA before continuing. Never add public to the staging search path.

Edit /etc/bld-staging/staging.env using the example. Use a percent-encoded password, same database name, staging login and a direct host. For managed PostgreSQL use the existing TLS requirements and a reachable Docker network. Create a separate bridge network with `docker network create bld-stage-db` if needed for managed database egress. For an existing local PostgreSQL container, inspect its network with `docker inspect bld_trainer_db --format '{{json .NetworkSettings.Networks}}'` and set STAGE_DB_NETWORK to that network. Use its unique database hostname and matching SSL settings. No host port is needed. Use a plain unquoted STAGE_FIREBASE_PROJECT value.

Use a separate test Firebase project. Enable the desired providers, authorize staging.blindfoldcubing.com, and use only test accounts. Install that project's Admin service account JSON as /etc/bld-staging/firebase.json and public Firebase web config JSON as /etc/bld-staging/web.json, both mode 600. The latter needs projectId, apiKey, appId, messagingSenderId and authDomain equal to PROJECT_ID.firebaseapp.com. Never place the service account inside the build context. GA, Tally, provider mail and lead exports are disabled. Firebase's own auth email is separate. The staging build replaces production frontend defaults only inside a temporary Git archive. Production share links may still point to the public website by design. Avoid sending test shares.

Set STAGE_SITE_PASSWORD in /etc/bld-staging/staging.env to a unique shared password. Staging then asks for that password on every page, asset and API route. The browser keeps an HttpOnly cookie after a correct entry. Do not use HTTP Basic Auth: the app already sends Firebase bearer tokens in Authorization. Keep the real password out of Git, shell history and chat logs. Deploy refuses CHANGE_ME or an empty value.

## 3. First deploy and future updates

Create a GitHub environment named staging restricted to the develop branch. Protect develop with PR review and restrict changes to deployment files to trusted maintainers. Leave environment reviewers off for automatic deploys or enable them for a manual approval gate. Use DEPLOY_HOST, DEPLOY_USER and DEPLOY_SSH_PRIVATE_KEY for the same host and set STAGING_HOST_FINGERPRINT to its verified SHA256 SSH host key fingerprint. Prefer environment-specific credentials. Never expose application DB secrets to Actions. Complete provisioning before merging the workflow into develop. Merge the setup PR to develop to start the first automatic deployment. For manual recovery only, after the merge and with Actions idle, use the following commands.

```bash
cd /opt/bld-staging
git fetch origin develop
git switch develop
git merge --ff-only origin/develop
bash ops/staging/deploy.sh "$(git rev-parse origin/develop)"
```

Pull requests targeting develop run the isolation check and the staging password-gate tests without staging credentials or deployment. Every push to develop, including merges, runs those checks and deploys that SHA via .github/workflows/deploy-staging.yml. Manual dispatch also requires develop and GitHub may require the workflow on the default branch for UI dispatch. main remains production. The staging deployment locks, builds both images, checks effective DB privileges, migrates, waits for both services and records the revision. Build or migration failures stop before replacing running containers. A health failure after replacement requires inspection. Use backward-compatible schema changes.

## 4. DNS, access and HTTPS

Create an A record for staging.blindfoldcubing.com pointing at the production droplet. Only add AAAA if IPv6 is configured. Use DNS-only routing if an IP allowlist is also enabled. Confirm resolution. In the existing gadisr/edge-proxy checkout on the droplet, use one new filename, never overwrite the apex vhost. Review the paths and replace the documentation IP and email before use. Keep any IP list private. An IP allowlist is optional extra cover. The password form is the access check that still leaves Authorization available for the app's Firebase bearer tokens.

```bash
APP=/opt/bld-staging/ops/staging
# Run from the edge-proxy checkout, with no existing staging.conf.
test ! -e nginx/conf.d/staging.conf || exit 1
printf 'allow %s;\n' '203.0.113.10/32' > nginx/conf.d/staging-access.inc
cp "$APP/acme.conf" nginx/conf.d/staging.conf
docker exec edge-nginx nginx -t && docker exec edge-nginx nginx -s reload
docker run --rm -v "$PWD/certbot/conf:/etc/letsencrypt" -v "$PWD/certbot/www:/var/www/certbot" certbot/certbot certonly --webroot -w /var/www/certbot --non-interactive --agree-tos --email admin@example.com -d staging.blindfoldcubing.com
# Continue only when the certificate exists at the path in staging.conf.
cp "$APP/staging.conf" nginx/conf.d/staging.conf
docker exec edge-nginx nginx -t && docker exec edge-nginx nginx -s reload
```

Confirm the existing renewal job includes this certificate and reloads nginx. Preserve the staging vhost and private access include across edge deployments. Test an allowed client and a denied client (403). For a CDN, configure verified client identity at the proxy before relying on client IP restrictions. Never allow a shared proxy address as a shortcut.

## 5. Verification and rollback

From any address, `/` and `/drill` should return the staging password page until the cookie is set. `/health` stays open for monitoring. After a correct password, expect successful responses with X-Environment staging and X-Robots-Tag noindex. The API health body should report healthy.

```bash
curl -sSI https://staging.blindfoldcubing.com/drill
curl -fsSi https://staging.blindfoldcubing.com/health
# In a browser, enter STAGE_SITE_PASSWORD, then open /drill and a lesson page.
# After the retention features merge, also test the coaching route with a test account.
docker ps --filter label=com.docker.compose.project=bld-staging
```

Check the STAGE label, a guest drill and a synthetic signed-in save. Verify the test row exists only in bld_staging, production counts and its Alembic revision are unchanged, all API requests are same-origin, and no production GA, mail or form submission occurs. Check production separately after each proxy change.

Rollback by merging a revert into develop. For an older compatible release, run the reviewed deploy script with a full ancestor SHA from the dedicated clone. Never downgrade public or automatically drop the staging schema. To suspend staging, first restrict its edge allowlist and reload after nginx -t, then stop only this Compose project from /opt/bld-staging.

```bash
STAGE_REV="$(cat /etc/bld-staging/current-revision)" docker compose -p bld-staging --env-file /etc/bld-staging/staging.env -f docker-compose.staging.yml stop bld-stage-api bld-stage-web
```

Production promotion is a separate reviewed merge to main. The staging workflow ignores pushes to main. Keep the staging environment restricted to develop after promotion. Do not copy staging tables, test credentials or the generated build archive.
