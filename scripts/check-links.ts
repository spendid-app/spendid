import { REPO_ROOT } from "./config";
import { checkLinks, collectMarkdownFiles, type LinkProblem } from "./links";

/**
 * Formats a broken link for the terminal.
 *
 * @param problem Broken link to format.
 * @returns One-line description.
 */
function formatProblem(problem: LinkProblem): string {
  return `${problem.file}: ${problem.href} (${problem.reason}).`;
}

/**
 * Checks the internal links of the repository's Markdown files and sets the exit code.
 */
function main(): void {
  const files = collectMarkdownFiles(REPO_ROOT);
  const problems = checkLinks(REPO_ROOT, files);
  const lines = problems.map(formatProblem);

  if (problems.length > 0) {
    lines.push(`${problems.length} broken link(s) in ${files.length} file(s).`);
    process.stderr.write(lines.join("\n") + "\n");
    process.exitCode = 1;

    return;
  }

  process.stdout.write(`${files.length} Markdown file(s) checked, no broken link.\n`);
}

main();
