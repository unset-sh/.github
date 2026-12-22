---
title: "GitHub organisation setup"
description: "Find unset.sh community defaults, repository navigation and starter workflow templates."
weight: 40
type: docs
cascade:
  type: docs
menus:
  main:
    weight: 40
params:
  doc_kind: overview
  checked_source_revision: "9422ac99e93d1edd167912deae75f7eb0b9861ec"
---

`unset-sh/.github` owns the organisation profile, repository map, community defaults and starter workflow templates.
Shared CI, release and documentation-export implementations live in `unset-sh/tooling`. Each consuming repository
chooses its events, permissions, inputs and reviewed workflow revision.

## Learn and use

- [How organisation defaults work](organisation-defaults.md): find policies, reporting routes and inherited forms.
- [Use the starter workflow templates](workflow-templates.md): install a small caller in a consuming repository.
- [Product documentation](https://github.com/unset-sh/unset/blob/HEAD/docs/README.md): find the app, API and development guides.
- [Automatic map publication](map-publication.md): follow source changes, generated updates and recovery.

## Understand and contribute

- [How organisation defaults work](organisation-defaults.md): understand inheritance, overrides and maintenance.
- [Repository map maintenance](../../README.md): edit its source and regenerate the navigation.
- [Repository instructions](../../CLAUDE.md): preserve ownership and review boundaries.

## Find shared developer tooling

The [tooling guide](https://github.com/unset-sh/tooling/blob/main/docs/_index.md) covers reusable workflow
inputs, source layout and release approval. The initial implementation remains unreleased at
version `0.0.0`. A repository's adoption is a separate reviewed change; creating a template or moving its implementation
does not establish automatic updates, merging or delivery.

## Source and publication

Maintain these pages in this repository. The standalone site and [export process](export-docs.md) have retired.
See the [repository README](../../README.md) and [licence](../../LICENSE).
