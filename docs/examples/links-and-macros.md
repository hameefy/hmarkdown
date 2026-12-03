# Example: links and macros

Use this file to test links and your math macros.

## Links

1. [Open the second file](second-file.md): it opens in a new tab.
2. [Jump to a section of the second file](second-file.md#the-last-section): opens it and scrolls down.
3. [Back to the top of this file](#example-links-and-macros): stays in this tab.
4. [The Quick Start Guide](../QUICKSTART.md): a file in another folder.
5. [KaTeX website](https://katex.org): opens your web browser.

## Macros

These use the macros that come with HMarkdown:
$\norm{x}_2$, $\abs{y}$, $\inner{x}{y}$, $A\T$, $x \in \R^n$ and

$$
x^\ast = \argmin_{x \in \R^n} \; \tfrac12 \norm{Ax - b}_2^2 .
$$

This one needs a macro you add yourself (click **Σ**, add the line
`\newcommand{\argmid}{\operatorname*{arg\,mid}}`, save, press <kbd>F5</kbd>).
Until then it shows in red:

$$
k^\ast = \argmid_{k} \abs{g_k}
$$

A macro defined inside a document works for the rest of that document only:
$\newcommand{\grad}{\nabla f} \grad(x_k)$, and later $\grad(x_{k+1})$.
