import type { Language } from './constants.js';

/**
 * Starter code for each language: read a name from the input and greet it. Used for a new room's
 * main file and when a one-file room switches to a language it has not used yet.
 */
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
  typescript: `import { readFileSync } from "node:fs";

const input: string = readFileSync(0, "utf8").trim();
const name: string = input || "world";

console.log(\`Hello, \${name}!\`);
`,
  java: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        String name = in.hasNextLine() ? in.nextLine().trim() : "";
        if (name.isEmpty()) {
            name = "world";
        }
        System.out.println("Hello, " + name + "!");
    }
}
`,
  c: `#include <stdio.h>
#include <string.h>

int main(void) {
    char name[256];
    if (!fgets(name, sizeof name, stdin) || name[0] == '\\n') {
        strcpy(name, "world");
    }
    name[strcspn(name, "\\n")] = '\\0';
    printf("Hello, %s!\\n", name);
    return 0;
}
`,
  csharp: `using System;

class Program
{
    static void Main()
    {
        var name = Console.ReadLine()?.Trim();
        if (string.IsNullOrEmpty(name))
        {
            name = "world";
        }
        Console.WriteLine($"Hello, {name}!");
    }
}
`,
  go: `package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

func main() {
	line, _ := bufio.NewReader(os.Stdin).ReadString('\\n')
	name := strings.TrimSpace(line)
	if name == "" {
		name = "world"
	}
	fmt.Printf("Hello, %s!\\n", name)
}
`,
  rust: `use std::io::{self, BufRead};

fn main() {
    let mut line = String::new();
    io::stdin().lock().read_line(&mut line).ok();
    let name = match line.trim() {
        "" => "world",
        trimmed => trimmed,
    };
    println!("Hello, {}!", name);
}
`,
  php: `<?php

$line = fgets(STDIN);
$name = $line === false ? '' : trim($line);
if ($name === '') {
    $name = 'world';
}
echo "Hello, {$name}!\\n";
`,
};
