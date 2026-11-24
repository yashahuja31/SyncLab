import type { Language } from './constants.js';

/** Starter code placed in a new room's shared document. */
export const STARTER_TEMPLATES: Record<Language, string> = {
  cpp: `#include <iostream>
#include <string>

int main() {
    std::string name;
    if (!std::getline(std::cin, name) || name.empty()) {
        name = "world";
    }
    std::cout << "Hello, " << name << "!" << std::endl;
    return 0;
}
`,
  python: `import sys


def main() -> None:
    name = sys.stdin.readline().strip() or "world"
    print(f"Hello, {name}!")


if __name__ == "__main__":
    main()
`,
  javascript: `const input = require("fs").readFileSync(0, "utf8").trim();
const name = input || "world";

console.log(\`Hello, \${name}!\`);
`,
};
