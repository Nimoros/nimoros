# Maintaining the private core

The two repositories have independent branches. Public pull requests stay in [Nimoros/nimoros](https://github.com/Nimoros/nimoros). The release source is [Nimoros/nimoros-core](https://github.com/Nimoros/nimoros-core). Keep this guide and any internal commits in the private repository.

## Check the checkout

Clone the private repository for internal work. In a new clone, add the public repository once with `git remote add public https://github.com/Nimoros/nimoros.git`. The original checkout already has both remotes.

| Remote | Destination | Use |
| --- | --- | --- |
| `origin` | `Nimoros/nimoros-core` | Private development and release pull requests |
| `public` | `Nimoros/nimoros` | Fetch reviewed changes and publish selected community branches |

Before transferring changes, run `git remote -v` and `git status --short --branch`. Start with a clean working tree. Avoid mirror pushes, pushing all branches or tags, and configuring multiple push URLs on the same remote.

## Bring an approved public change into core

1. Review the public pull request, including test and workflow edits. Check the `verify` result for the final revision. Prefer squash merges so each public change corresponds to one commit.
2. In the private checkout, fetch both branches. Set `PUBLIC_SHA` to the reviewed squash commit on the public default branch.

   ```sh
   git fetch --no-tags public main
   git fetch --no-tags origin main
   git merge-base --is-ancestor "$PUBLIC_SHA" public/main
   git show --stat "$PUBLIC_SHA"
   ```

3. Stop if the ancestry check fails or the change differs from the one reviewed. Prepare a private change on a new branch. Resolve conflicts in the private checkout or cancel with `git cherry-pick --abort`.

   ```sh
   git switch --no-track -c "import/$PUBLIC_SHA" origin/main
   git cherry-pick -x "$PUBLIC_SHA"
   git diff origin/main...HEAD
   ```

4. Run the [local checks](../CONTRIBUTING.md). After review, push only this branch and open a private pull request.

   ```sh
   git push -u origin "HEAD:refs/heads/import/$PUBLIC_SHA"
   gh pr create --repo Nimoros/nimoros-core --base main --head "import/$PUBLIC_SHA"
   ```

5. Inspect the private diff and wait for `verify` before merging. On plans without private branch protection, the maintainer must enforce this step. Keep write access limited to trusted maintainers.

## Share a selected change publicly

Start from `public/main` in a separate worktree. This keeps the branch history independent of private changes. Choose a new branch name and worktree directory for each change.

```sh
git fetch --no-tags public main
git worktree add --no-track -b community/example ../nimoros-public-change public/main
cd ../nimoros-public-change
```

Make only the intended public edits. If transferring an isolated commit, use `git cherry-pick --no-commit` with that commit's ID, inspect the staged diff, and write a public commit message. Preserve authorship for contributed changes. Check for private code, configuration, credentials, internal URLs, commit messages and author metadata before publishing.

```sh
git log --oneline public/main..HEAD
git diff --check public/main...HEAD
git diff public/main...HEAD
```

After approval, push the specific branch and open a public pull request.

```sh
git push public HEAD:refs/heads/community/example
gh pr create --repo Nimoros/nimoros --base main --head community/example
```

## Production handoff

Check the production service's source in Railway before merging public changes. Select the private repository and its `main` branch, verify access for the Railway GitHub App, and enable **Wait for CI** when available. Check each worker's source as well. Confirm the running revision using the [deployment checks](production.md). A GitHub branch rule cannot change an external deployment integration.
