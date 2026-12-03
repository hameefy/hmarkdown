// highlight.js with the ~36 common languages plus the ones used in
// numerical/scientific work. Everything is bundled; nothing is fetched.
import hljs from "highlight.js/lib/common";
import matlab from "highlight.js/lib/languages/matlab";
import latex from "highlight.js/lib/languages/latex";
import julia from "highlight.js/lib/languages/julia";
import powershell from "highlight.js/lib/languages/powershell";
import dos from "highlight.js/lib/languages/dos";
import fortran from "highlight.js/lib/languages/fortran";
import mathematica from "highlight.js/lib/languages/mathematica";
import scilab from "highlight.js/lib/languages/scilab";
import dockerfile from "highlight.js/lib/languages/dockerfile";

hljs.registerLanguage("matlab", matlab);
hljs.registerLanguage("latex", latex);
hljs.registerLanguage("julia", julia);
hljs.registerLanguage("powershell", powershell);
hljs.registerLanguage("dos", dos);
hljs.registerLanguage("fortran", fortran);
hljs.registerLanguage("mathematica", mathematica);
hljs.registerLanguage("scilab", scilab);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerAliases(["tex", "bibtex"], { languageName: "latex" });
hljs.registerAliases(["octave", "m"], { languageName: "matlab" });
hljs.registerAliases(["ps1", "pwsh"], { languageName: "powershell" });
hljs.registerAliases(["bat", "cmd"], { languageName: "dos" });
hljs.registerAliases(["jl"], { languageName: "julia" });

export default hljs;
