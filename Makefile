.PHONY: all demo check-etherscan verify-sepolia test-etherscan deploy wallet-bundle sepolia-wallet build test test-contracts test-deployment test-frontend test-e2e bigtest test-gas clean fclean re install-forge install-deps up down chain-up chain-down frontend-up deploy-local deploy-sepolia up-sepolia ensure-local-deployment check-sepolia-wallet-rpc

FORGE ?= $(or $(shell command -v forge),$(HOME)/.foundry/bin/forge)
CAST ?= $(or $(shell command -v cast),$(HOME)/.foundry/bin/cast)
CODE := code
COMPOSE ?= $(shell if docker compose version >/dev/null 2>&1; then echo docker compose; else echo docker-compose; fi) -f deployment/compose.yaml
ANVIL_PORT ?= 8545
FRONTEND_PORT ?= 8080
LOCAL_RPC_URL ?= http://127.0.0.1:$(ANVIL_PORT)
WALLET_RPC_URL ?= http://127.0.0.1:$(ANVIL_PORT)
LOCAL_SENDER ?= 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
DEPLOY_SCRIPT := script/DeployTokenZswap.s.sol:DeployTokenZswap
EXPORT_FRONTEND := python3 deployment/scripts/export_frontend.py
SEPOLIA_WALLET_RPC ?= https://ethereum-sepolia-rpc.publicnode.com
export SEPOLIA_WALLET_RPC

OPENZEPPELIN_VERSION := cab19933c33c2ad1d4c7a84864a3601dddfd16f3
FORGE_STD_VERSION := bf647bd6046f2f7da30d0c2bf435e5c76a780c1b

all: build

install-forge:
	@if [ ! -x "$(FORGE)" ]; then \
		echo "Forge not installed. Installing Foundry..."; \
		curl -L https://foundry.paradigm.xyz | bash; \
		$(HOME)/.foundry/bin/foundryup; \
	else \
		echo "Forge already installed."; \
	fi

install-deps: install-forge
	@if [ ! -d "$(CODE)/lib/openzeppelin-contracts" ]; then \
		echo "Installing OpenZeppelin..."; \
		cd $(CODE) && $(FORGE) install OpenZeppelin/openzeppelin-contracts@$(OPENZEPPELIN_VERSION) --no-git; \
	fi
	@if [ ! -d "$(CODE)/lib/forge-std" ]; then \
		echo "Installing forge-std..."; \
		cd $(CODE) && $(FORGE) install foundry-rs/forge-std@$(FORGE_STD_VERSION) --no-git; \
	fi

build: install-deps
	cd $(CODE) && $(FORGE) build

wallet-bundle: build
	python3 -B deployment/scripts/wallet_bundle.py

# Start the local MetaMask UI. Only the operator can confirm transactions.
deploy:
	npm --prefix frontend ci --no-fund --no-audit
	$(MAKE) sepolia-wallet

check-etherscan verify-sepolia:
	@test -d frontend/node_modules/ethers || npm --prefix frontend ci --no-fund --no-audit
	node frontend/scripts/verify-sepolia.mjs $(if $(filter check-etherscan,$@),check,verify)

test-etherscan:
	node frontend/scripts/etherscan.test.mjs

sepolia-wallet:
	npm --prefix frontend run sepolia

test: test-contracts test-deployment test-frontend test-etherscan

test-contracts: install-deps
	cd $(CODE) && $(FORGE) test

test-deployment:
	python3 -B -m unittest discover -s deployment/scripts

test-frontend:
	npm --prefix frontend test

test-e2e:
	npm --prefix frontend run test:e2e

bigtest: install-deps
	cd $(CODE) && $(FORGE) test -vvv

test-gas: install-deps
	cd $(CODE) && $(FORGE) test --gas-report

clean:
	cd $(CODE) && $(FORGE) clean

fclean: clean

re: fclean
	$(MAKE) build

chain-up:
	ANVIL_PORT=$(ANVIL_PORT) $(COMPOSE) up -d --build chain
	@for attempt in $$(seq 1 20); do \
		if [ "$$($(CAST) chain-id --rpc-url '$(LOCAL_RPC_URL)' 2>/dev/null)" = 31337 ]; then exit 0; fi; \
		sleep 1; \
	done; echo "Local Anvil RPC did not become ready" >&2; exit 1

chain-down:
	$(COMPOSE) down

# Serve the existing Sepolia deployment independently of local test exports.
demo:
	python3 -B deployment/scripts/check_demo.py
	MANIFEST_DIR=./sepolia FRONTEND_PORT=$(FRONTEND_PORT) $(COMPOSE) up -d --no-deps --build frontend
	python3 -B deployment/scripts/check_demo.py $(FRONTEND_PORT)

up: chain-up
	$(MAKE) ensure-local-deployment
	$(MAKE) frontend-up

down: chain-down

frontend-up:
	@test -f frontend/public/deployment.json || (echo "Deploy the contracts before starting the frontend" >&2; exit 1)
	FRONTEND_PORT=$(FRONTEND_PORT) $(COMPOSE) up -d --build frontend

ensure-local-deployment:
	@deployment_amm="$$($(EXPORT_FRONTEND) 31337 --current-amm --rpc-url '$(WALLET_RPC_URL)' 2>/dev/null)"; \
	if [ -n "$$deployment_amm" ] && $(CAST) call --rpc-url '$(LOCAL_RPC_URL)' "$$deployment_amm" 'tokenA()(address)' >/dev/null 2>&1; then \
		echo "Using the existing Anvil deployment"; \
	else \
		$(MAKE) deploy-local; \
	fi

deploy-local: install-deps
	@test "$$($(CAST) chain-id --rpc-url '$(LOCAL_RPC_URL)')" = 31337 || (echo "Expected an Anvil RPC (chain ID 31337)" >&2; exit 1)
	cd $(CODE) && $(FORGE) script $(DEPLOY_SCRIPT) --rpc-url '$(LOCAL_RPC_URL)' --sender '$(LOCAL_SENDER)' --unlocked --broadcast
	$(EXPORT_FRONTEND) 31337 --rpc-url '$(WALLET_RPC_URL)'

check-sepolia-wallet-rpc: install-forge
	@$(EXPORT_FRONTEND) 11155111 --rpc-url "$$SEPOLIA_WALLET_RPC" --validate-rpc
	@test "$$($(CAST) chain-id --rpc-url "$$SEPOLIA_WALLET_RPC")" = 11155111 || (echo "Expected a public Sepolia wallet RPC (chain ID 11155111)" >&2; exit 1)

deploy-sepolia: install-deps check-sepolia-wallet-rpc
	@test -n "$$SEPOLIA_RPC_URL" && test -n "$$SEPOLIA_ACCOUNT" || (echo "Set SEPOLIA_RPC_URL and SEPOLIA_ACCOUNT first" >&2; exit 1)
	@test "$$($(CAST) chain-id --rpc-url "$$SEPOLIA_RPC_URL")" = 11155111 || (echo "Expected a Sepolia RPC (chain ID 11155111)" >&2; exit 1)
	cd $(CODE) && $(FORGE) script $(DEPLOY_SCRIPT) --rpc-url "$$SEPOLIA_RPC_URL" --account "$$SEPOLIA_ACCOUNT" --broadcast
	$(EXPORT_FRONTEND) 11155111 --rpc-url "$$SEPOLIA_WALLET_RPC"

up-sepolia: check-sepolia-wallet-rpc
	$(EXPORT_FRONTEND) 11155111 --rpc-url "$$SEPOLIA_WALLET_RPC"
	$(MAKE) frontend-up
