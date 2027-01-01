# The synthetic data and the Concilium step. Needs Python 3.11 or later.
#
#   make providers SOURCE=<coherent-11-07-2022.zip, or patient G's FHIR bundle>
#   make check     [DENY_LIST=<json of terms that must not appear>]
#   make reconcile
#   make data      SOURCE=...      (all three)

PYTHON ?= python3
VENV := reconcile/.venv
VPY := $(VENV)/bin/python

.PHONY: data providers check reconcile venv clean-venv

data: providers check reconcile

$(VPY): reconcile/requirements.txt
	$(PYTHON) -m venv $(VENV)
	$(VENV)/bin/pip install --quiet --require-hashes -r reconcile/requirements.txt
	touch $(VPY)

venv: $(VPY)

providers:
	@test -n "$(SOURCE)" || (echo "SOURCE= the Coherent zip or patient G's bundle (see README)"; exit 2)
	$(PYTHON) -I pipeline/make_providers.py --source "$(SOURCE)"

check:
	$(PYTHON) -I pipeline/check_providers.py $(if $(DENY_LIST),--deny-list "$(DENY_LIST)")

reconcile: $(VPY)
	$(VPY) -I reconcile/reconcile.py
	node scripts/check-reconciled.mjs

clean-venv:
	rm -rf $(VENV)
