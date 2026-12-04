# Deploying the MediTwist sandbox (container host profile)

One Linux virtual machine runs four containers: Caddy (TLS proxy), the MediTwist app, SQL Server 2022
Express and two one-shot initialisers (database setup, then migrations and workspace provisioning).

## 1. Server
- Ubuntu 24.04 LTS (or any Linux with Docker), 4 vCPU, 16 GB memory, 100 GB disk. SQL Server needs at least 2 GB.
- A DNS name pointing at the server, for example `sandbox.example.com`.
- Firewall: open 80 and 443 only. Close SSH to the world (allow your office range).

## 2. Install Docker and git
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # log out and in again
sudo apt-get install -y git
```

## 3. Get the code
```bash
git clone <your private repository url> meditwist && cd meditwist
```
(or unzip the delivery archive and `cd meditwist`).

## 4. Create the secrets file (host only)
```bash
SANDBOX_DOMAIN=sandbox.example.com SANDBOX_TLS=ops@example.com ./sandbox.sh init-env
```
This writes `sandbox/.env` (mode 600) with random database passwords and keys, builds the image, and
creates the vendor admin code in `sandbox/.codes/platform.txt` (its hash goes into `.env`).
`SANDBOX_TLS` is an e-mail address for a public Let's Encrypt certificate, or `internal` for a
self-signed certificate (laptop or private network).

## 5. Choose the workspaces
Edit `sandbox/workspaces.json`: one entry per client (code a-z0-9, display name, colour, country,
time zone, languages, template, expiry). No secrets go in this file.

## 6. Start
```bash
./sandbox.sh up
```
The first start pulls images, builds the database, applies every script, signs nothing (packs are
pre-signed), creates every workspace and writes one access code per workspace to `sandbox/.codes/`.
It ends with `Ready: https://<domain>:443/`.

## 7. Check
```bash
./sandbox.sh status
./sandbox.sh test
./sandbox.sh verify-queries harbourview
```

## 8. Operations
- Restart policy `unless-stopped` on db, app and proxy; the initialisers run once per `up`.
- Uptime check: monitor `https://<domain>/health/ready` (200 = app and database reachable).
- Logs: Docker's json-file driver; set rotation in `/etc/docker/daemon.json`
  (`{"log-driver":"json-file","log-opts":{"max-size":"20m","max-file":"14"}}`).
- Weekly: `./sandbox.sh rebuild` (resets every workspace; codes unchanged).
- Back up `sandbox/.env` and `sandbox/.codes/` (for example to a password manager). The database
  needs no backup: it is rebuilt from Git.
- Updates: `git pull && ./sandbox.sh up` (rebuilds the image, applies new migrations).

## Presenter laptop profile
The same commands on Docker Desktop with `SANDBOX_DOMAIN=localhost SANDBOX_TLS=internal`. The browser
will warn about the local certificate once; accept it (or trust Caddy's local CA).

## Behind a TLS-inspecting proxy
Build the image yourself with the proxy CA as a build secret (the CA is never stored in the image),
then tell `sandbox.sh` not to build:
```bash
docker build --secret id=extra_ca,src=/path/proxy-ca.crt --build-arg HTTPS_PROXY=http://proxy:3128 -t meditwist-sandbox:latest .
SANDBOX_NO_BUILD=1 ./sandbox.sh init-env
SANDBOX_NO_BUILD=1 ./sandbox.sh up
```
Rebuild the image the same way after each `git pull`.
