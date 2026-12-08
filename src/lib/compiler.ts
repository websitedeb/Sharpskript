import type { CstNode, IToken } from "chevrotain";
import { FCompiler } from "../tools/functionCreator.js";

export class Compiler {
    private output: string[] = [];

    private addToOutput(line: string) {
        this.output.push(line);
    }

    public compile(cst: CstNode): string {
        const statements = Object.values(cst.children)
            .flat() as CstNode[];

        for (const node of statements.sort((left, right) => this.startOffset(left) - this.startOffset(right))) {
            switch (node.name) {
                case "variableStatement":
                    this.output.push(this.compileVariable(node));
                    break;
                case "reAssignmentStatement":
                    this.output.push(this.compileAssignment(node));
                    break;
                case "expressionStatement":
                    this.output.push(this.compileExpression(node));
                    break;
            }
            new FCompiler("printStatement", "console.log", 1, this.compileExpressionNode.bind(this), this.addToOutput.bind(this)).compile(node);
        }

        return this.output.join("\n");
    }

    private compileVariable(node: CstNode): string {
        const identifier = node.children.Identifier?.[0] as IToken;
        const declarationNode = node.children.declaration?.[0] as CstNode;
        const valueNode = node.children.value?.[0] as CstNode;
        const scopeNode = node.children.scope?.[0] as CstNode;

        let name = identifier.image;
        const declaration = this.compileDeclaration(declarationNode);
        const value = this.compileValue(valueNode);
        const scope = this.compileScope(scopeNode);

        if (scope == "local") {
            return `${declaration} ${name} = ${value};`;
        } 
        else if (scope == "global") {
            if (declaration == "const") {
                this.output.unshift(`${declaration} ${name} = ${value};`);
                return "";
            }
            else if (declaration == "let") {
                this.output.unshift(`${declaration} ${name};`);
                return `${name} = ${value};`
            }
            else {
                throw new Error("Something went wrong with the declaration...");
            }
        }
        else {
            throw new Error("Something went wrong with the scope...");
        }
    }

    private compileAssignment(node: CstNode): string {
        const identifier = node.children.Identifier?.[0] as IToken;

        const valueNode = node.children.value?.[0] as CstNode;

        let name;
        if (node.children.OrigChild) {
            let key = "";
            node.children.OrigChild?.forEach((child) => {
                key += "." + (child as IToken).image;
            });
            name = identifier.image + key;
        } else {
            name = identifier.image;
        }

        const increment = node.children.Increment?.[0] as IToken | undefined;
        const decrement = node.children.Decrement?.[0] as IToken | undefined;
        if (increment || decrement) {
            return `${name}${(increment ?? decrement)!.image};`;
        }

        const value = this.compileValue(valueNode);
        const operator = ["AddSelf", "SubtractSelf", "MultiplySelf", "DivideSelf", "ModulusSelf", "ExpSelf"]
            .map(key => node.children[key]?.[0] as IToken | undefined)
            .find(Boolean);
        const operation = operator
            ? (operator.tokenType.name === "ExpSelf" ? "**=" : operator.image)
            : "=";

        return `${name} ${operation} ${value};`;
    }

    private compileValue(node: CstNode): string {
        return this.compileExpressionNode(node.children.expression?.[0] as CstNode);
    }

    private compileDeclaration(node : CstNode) : string {
        const varToken = node.children.Var?.[0] as IToken;

        if (varToken) {
            return "let";
        }

        const constToken = node.children.Const?.[0] as IToken;

        if (constToken) {
            return "const";
        }

        throw new Error("Unknown declaration.");
    }

    private compileScope(scopeNode : CstNode) : string {
        const localToken = scopeNode.children.Local?.[0];

        if (localToken) {
            return "local";
        }

        const globalToken = scopeNode.children.Global?.[0];

        if (globalToken) {
            return "global";
        }

        throw new Error("Unknown Scope");
    }

    public compileExpression(node : CstNode) : string {
        return `${this.compileExpressionNode(node.children.expression?.[0] as CstNode)};`;
    }

    private compileExpressionNode(node: CstNode): string {
        if (node.name === "obj") {
            return this.compileObject(node);
        }
        const tokens = this.collectTokens(node);
        const objectNodes = this.findNodes(node, "obj").sort((left, right) => this.startOffset(left) - this.startOffset(right));
        const objectsByStart = new Map(objectNodes.map(object => [this.startOffset(object), object]));
        const compiled: string[] = [];
        for (let index = 0; index < tokens.length;) {
            const token = tokens[index] as IToken;
            const object = objectsByStart.get(token.startOffset);
            if (object) {
                const endOffset = this.collectTokens(object).at(-1)?.endOffset ?? token.startOffset;
                compiled.push(this.compileObject(object));
                while (index < tokens.length && (tokens[index] as IToken).startOffset <= endOffset) index++;
                continue;
            }
            compiled.push(token.image === "^" ? "**" : token.image === ".." ? "+" : token.image);
            index++;
        }
        return compiled.map(token => token === "not" ? "!" : token === "and" ? "&&" : token === "or" ? "||" : token).join(" ");
    }

    private compileObject(node: CstNode): string {
        const properties = (node.children.objectProperty ?? []) as CstNode[];
        const entries = properties.map(property => {
            const key = property.children.key?.[0] as IToken;
            const value = property.children.value?.[0] as CstNode;
            return `${key.image}: ${this.compileValue(value)}`;
        });
        return `{ ${entries.join(", ")} }`;
    }

    private findNodes(node: CstNode, name: string): CstNode[] {
        const matches = node.name === name ? [node] : [];
        for (const children of Object.values(node.children)) {
            for (const child of children) {
                if (!("image" in child)) matches.push(...this.findNodes(child as CstNode, name));
            }
        }
        return matches;
    }

    private collectTokens(node: CstNode): IToken[] {
        return Object.values(node.children).flatMap(children => children.flatMap(child =>
            "image" in child ? [child as IToken] : this.collectTokens(child as CstNode)
        )).sort((left, right) => left.startOffset - right.startOffset);
    }

    private startOffset(node: CstNode): number {
        return this.collectTokens(node)[0]?.startOffset ?? Number.MAX_SAFE_INTEGER;
    }
}
