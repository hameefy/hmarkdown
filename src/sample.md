---
title: HMarkdown sample document
author: HMarkdown
tags: [markdown, katex, mermaid]
---

# Welcome to HMarkdown

HMarkdown shows Markdown files the way GitHub does, with **mathematics**, **diagrams** and
**highlighted code**, and it never connects to the internet. This page shows every feature.
Press <kbd>Ctrl</kbd>+<kbd>F</kbd> to search it, <kbd>Ctrl</kbd>+<kbd>P</kbd> to print it, or
<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> to switch between light and dark.

> [!NOTE]
> The table above is the file's *front matter* (the `---` block at the top of the file).

## Contents

1. [Mathematics](#mathematics)
2. [Diagrams](#diagrams)
3. [Code](#code)
4. [Everything else](#everything-else)
5. [Keyboard shortcuts](#keyboard-shortcuts)

## Mathematics

Inline math works with dollars, $f(x) = \tfrac12 x\T A x - b\T x$, or with brackets,
\(\nabla f(x) = Ax - b\). Display math works with `$$ … $$` and `\[ … \]`:

$$
\min_{x \in \R^n} f(x), \qquad f \colon \R^n \to \R \text{ continuously differentiable.}
$$

\[
x_{k+1} = x_k + \alpha_k d_k, \qquad
d_{k} = -g_{k} + \beta_k d_{k-1}, \qquad
\beta_k^{\mathrm{FR}} = \frac{\norm{g_k}^2}{\norm{g_{k-1}}^2}.
\]

Equations can be numbered with `\tag`:

$$
f(x_k + \alpha_k d_k) \le f(x_k) + \delta \alpha_k g_k\T d_k \tag{2.1}
$$

$$
\begin{aligned}
\abs{g(x_k+\alpha_k d_k)\T d_k} &\le -\sigma\, g_k\T d_k, \\
0 < \delta &< \sigma < 1 .
\end{aligned} \tag{2.2}
$$

A fenced `math` block also works:

```math
x^\ast = \argmin_{x \in \R^n} \; \tfrac12 \norm{Ax-b}_2^2
```

The commands `\R`, `\norm`, `\abs`, `\argmin` and `\T` come from your **math macros file**
(the $\Sigma$ button in the toolbar). Copy an equation and you get its LaTeX source.

## Diagrams

Click a diagram (or its **Expand** button) to open it full screen: scroll to zoom, drag to move,
<kbd>Esc</kbd> to close. A printed copy or PDF is static; use your PDF reader's zoom there
(the diagrams stay sharp).

```mermaid
flowchart LR
    A[Start: $x_0$, $d_0 = -g_0$] --> B{Converged?}
    B -- yes --> E[Stop]
    B -- no --> C[Line search: $\alpha_k$]
    C --> D[Update $x_k$, $g_k$, $\beta_k$, $d_k$]
    D --> B
```

```mermaid
sequenceDiagram
    participant S as Student
    participant H as Supervisor
    S->>H: Sends draft (v1)
    H-->>S: Comments on Section 3
    S->>H: Revised draft (v2)
    H-->>S: Ready to submit
```

## Code

```python
import numpy as np

def fletcher_reeves(f, grad, x, tol=1e-6, max_iter=1000):
    """Nonlinear conjugate gradient (Fletcher-Reeves) with Armijo backtracking."""
    g = grad(x)
    d = -g
    for k in range(max_iter):
        if np.linalg.norm(g) < tol:
            break
        alpha = 1.0
        while f(x + alpha * d) > f(x) + 1e-4 * alpha * g @ d:
            alpha *= 0.5
        x = x + alpha * d
        g_new = grad(x)
        beta = (g_new @ g_new) / (g @ g)
        d, g = -g_new + beta * d, g_new
    return x, k
```

```matlab
function x = steepest_descent(A, b, x, tol)
    r = b - A*x;
    while norm(r) > tol
        alpha = (r'*r) / (r'*A*r);
        x = x + alpha*r;
        r = b - A*x;
    end
end
```

## Everything else

| Method | Direction | Global convergence |
|:--|:--|:--:|
| Steepest descent | $-g_k$ | ✓ |
| Fletcher–Reeves | $-g_k + \beta_k^{\mathrm{FR}} d_{k-1}$ | ✓ (strong Wolfe) |
| Polak–Ribière–Polyak | $-g_k + \beta_k^{\mathrm{PRP}} d_{k-1}$ | with restarts |

- [x] Render Markdown like GitHub
- [x] Mathematics and diagrams
- [x] Editor with live preview (<kbd>Ctrl</kbd>+<kbd>E</kbd>)

> [!TIP]
> Links to other `.md` files open in a new tab; web links open in your browser.

> [!WARNING]
> Remote images such as the one below are blocked until you press **Load remote images**,
> so HMarkdown never goes online by itself.

![The HMarkdown icon, loaded from GitHub](https://raw.githubusercontent.com/hameefy/hmarkdown/main/src-tauri/icons/128x128.png)

<details>
<summary>Click to show a hidden section</summary>

Collapsed sections are opened automatically when you print or when *Find* lands inside them.
H<sub>2</sub>O and x<sup>2</sup> use plain HTML.

</details>

A sentence with a footnote.[^1]

[^1]: Footnotes appear at the end of the document.

## Keyboard shortcuts

| Keys | Action | Keys | Action |
|--|--|--|--|
| <kbd>Ctrl</kbd>+<kbd>O</kbd> | Open files | <kbd>Ctrl</kbd>+<kbd>W</kbd> | Close tab |
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | Find | <kbd>F3</kbd> / <kbd>Shift</kbd>+<kbd>F3</kbd> | Next / previous match |
| <kbd>Ctrl</kbd>+<kbd>P</kbd> | Print | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Export PDF |
| <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | Next tab | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Theme |
| <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Text size | <kbd>F5</kbd> | Reload file and macros |
| <kbd>Ctrl</kbd>+<kbd>E</kbd> | Editor on / off | <kbd>Ctrl</kbd>+<kbd>N</kbd> | New document |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Save as |
