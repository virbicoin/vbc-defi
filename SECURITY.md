# Security Policy

This repository holds the sources of the DEX, farm, launchpad and token contracts deployed on
VirBiCoin (chain ID 329), which the [README](README.md#contracts) lists with their addresses,
and the tests for them. A deployed contract cannot be changed: a fix means a new deployment.

## Supported Versions

The contracts at the addresses in the README. The sources in `contracts/` are the ones verified
on the [explorer](https://explorer.virbicoin.com) for those addresses.

## Reporting a Vulnerability

**Do not open a public issue, pull request or discussion for a security problem.**

Report it privately through either channel:

1. **GitHub Security Advisories (preferred).** Open the repository's
   [**Security** tab → **Report a vulnerability**](https://github.com/virbicoin/vbc-defi/security/advisories/new).
   Only you and the maintainers see the advisory.
2. **Email.** Write to [security@virbicoin.com](mailto:security@virbicoin.com). The project
   does not publish a PGP key, so email is not end-to-end encrypted: for details that must stay
   confidential, use the GitHub channel or ask in your first message for another way to send
   them.

Please include the affected contract and function, the impact, and steps or a test that
reproduce it. We aim to acknowledge a report within a few business days. There is no paid bug
bounty.

## Scope

In scope, for example: a way to take tokens or VBC from a pair, the farm, WVBC or a token
factory, to change a contract's state without the right to, or to make a function fail for
everyone.

The behaviour described in the README under "Known behaviour of the deployed contracts" is
known. A problem in the explorer's DEX, farm or launchpad pages belongs to
[vbc-explorer](https://github.com/virbicoin/vbc-explorer/security/advisories/new), and one in
a node client to [go-virbicoin](https://github.com/virbicoin/go-virbicoin/security/advisories/new)
(Gvbc) or [open-virbicoin](https://github.com/virbicoin/open-virbicoin/security/advisories/new)
(Ovbc).
