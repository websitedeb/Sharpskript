import type { CstNode, IToken } from "chevrotain";
import { FSemantics } from "../tools/functionCreator.js";

type Variable = {
    name: string;
    scope: string;
    type: string;
    declaration: string;
    isNullable: boolean;
    value: string;
};

export class SemanticAnalyzer {
    private variables = new Map<string, Variable>();

    analyze(cst: CstNode) {
        this.visitProgram(cst);
    }

    private visitProgram(node: CstNode) {
        const statements = Object.values(node.children)
            .flat() as CstNode[];

        for (const statement of statements.sort((left, right) => this.startOffset(left) - this.startOffset(right))) {
            switch (statement.name) {
                case "variableStatement":
                    this.visitVariableStatement(statement);
                    break;
                case "reAssignmentStatement":
                    this.visitReStatement(statement);
                    break;
                case "expressionStatement":
                    this.visitExpressionStatement(statement);
                    break;
            }
            new FSemantics("printStatement", this.inferType.bind(this), 1, ["string", "integer", "double", "boolean", "char", "null", "obj"]).statement(statement);
        }
    }

    private visitVariableStatement(node: CstNode) {
        const scopeNode = node.children.scope?.[0] as CstNode;
        const typeNode = node.children.type?.[0] as CstNode;
        const declarationNode = node.children.declaration?.[0] as CstNode;
        const valueNode = node.children.value?.[0] as CstNode;
        const isNullable = node.children.Nullable !== undefined;

        const identifier = node.children.Identifier?.[0] as IToken;

        const name = identifier.image;

        const scope = this.getScope(scopeNode);
        const type = this.getType(typeNode);
        const declaration = this.getDeclaration(declarationNode);

        if (this.variables.has(name)) {
            throw new Error(
                `Variable '${name}' has already been declared.`
            );
        }

        if (!this.isValueAssignableTo(type, valueNode, isNullable)) {
            throw new Error(
                `Assigned value is not valid for variable '${name}' of type '${type}'.`
            );
        }

        if (type != "obj") {
            this.variables.set(name, {
                name,
                scope,
                type,
                declaration,
                value: this.describeExpression(valueNode),
                isNullable
            });   
        } 
        else {
            this.registerObjectProperties(valueNode, name, scope, declaration);
        }
    }

    private registerObjectProperties(node: CstNode, parentName: string, scope: string, declaration: string): void {
        const objectNode = this.findNode(node, "obj");
        if (!objectNode) throw new Error(`Expected object value for '${parentName}'.`);

        const properties = (objectNode.children.objectProperty ?? []) as CstNode[];
        for (const property of properties) {
            const typeNode = property.children.type?.[0] as CstNode;
            const keyToken = property.children.key?.[0] as IToken;
            const valueNode = property.children.value?.[0] as CstNode;
            const propertyType = this.getType(typeNode);
            const nullable = property.children.Nullable !== undefined;
            const propertyName = `${parentName}.${keyToken.image}`;

            if (!this.isValueAssignableTo(propertyType, valueNode, nullable)) {
                throw new Error(`Assigned value is not valid for variable '${propertyName}' of type '${propertyType}'.`);
            }

            if (propertyType === "obj") {
                this.registerObjectProperties(valueNode, propertyName, scope, declaration);
            } else {
                this.variables.set(propertyName, {
                    name: propertyName,
                    scope,
                    type: propertyType,
                    declaration,
                    value: this.describeExpression(valueNode),
                    isNullable: nullable
                });
            }
        }
    }

    private findNode(node: CstNode, name: string): CstNode | undefined {
        if (node.name === name) return node;
        for (const children of Object.values(node.children)) {
            for (const child of children) {
                if (!("image" in child)) {
                    const found = this.findNode(child as CstNode, name);
                    if (found) return found;
                }
            }
        }
        return undefined;
    }

    private visitReStatement(node : CstNode){
        const increment = node.children.Increment?.[0] as IToken | undefined;
        const decrement = node.children.Decrement?.[0] as IToken | undefined;
        if (increment || decrement) {
            const identifier = node.children.Identifier?.[0] as IToken;
            const children = (node.children.OrigChild ?? []) as IToken[];
            const name = [identifier.image, ...children.map(child => child.image)].join(".");
            const data = this.variables.get(name);
            if (!data) throw new Error(`${name} hasn't been declared.`);
            if (data.declaration === "const") throw new Error(`${name} is a constant, you can't re-assign it!`);
            if (!this.isNumeric(data.type)) throw new Error(`${name} must be numeric to use ${increment ? "++" : "--"}.`);
            const delta = increment ? "+ 1" : "- 1";
            this.changeVariableValue({ ...data, value: `${data.value} ${delta}` });
            return;
        }

        if (node.children.OrigChild) {
            const valueNode = node.children.value?.[0] as CstNode;
            const Parent = node.children.Identifier?.[0] as IToken;
            let key = `${Parent.image}`;

            node.children.OrigChild?.forEach((child) => {
                key += "." + (child as IToken).image;
            });

            const data = this.variables.get(key);

            if (!data) throw new Error(`${key} dosn't exist!`);

            if (data.declaration == "const") throw new Error(`${key} is a constant, you cant re-assign it!`);

            if (!this.isValueAssignableTo(data.type, valueNode, data.isNullable)) {
                throw new Error(
                    `${key} cannot be assigned that value.`
                );
            }

            this.changeVariableValue({ ...data, value: this.describeExpression(valueNode)});
        } else {
            const valueNode = node.children.value?.[0] as CstNode;
            const identifier = node.children.Identifier?.[0] as IToken;
            const name = identifier.image;

            const data = this.variables.get(name);

            if (!data) throw new Error(`${name} dosn't exist!`);

            if (data?.declaration == "const") throw new Error(`${name} is a constant, you cant re-assign it!`);

            if (!this.isValueAssignableTo(data.type, valueNode, data.isNullable)) {
                throw new Error(
                    `${name} cannot be assigned that value.`
                );
            }

            this.changeVariableValue({ ...data, value: this.describeExpression(valueNode) });
        }   
    }

    private changeVariableValue(newVar : Variable) {
        const name = newVar.name;

        this.variables.delete(newVar.name);
        this.variables.set(name, newVar);
    }

    private getScope(node: CstNode): string {
        if (node.children.Local) {
            return "local";
        }

        if (node.children.Global) {
            return "global";
        }

        throw new Error("Invalid scope.");
    }

    private getType(node: CstNode): string {
        if (node.children.StringKeyword) {
            return "string";
        }

        if (node.children.IntegerKeyword) {
            return "integer";
        }

        if (node.children.BooleanKeyword) {
            return "boolean";
        }

        if (node.children.DoubleKeyword) {
            return "double";
        }

        if (node.children.CharacterKeyword) {
            return "char";
        }

        if (node.children.ObjectKeyword) {
            return "obj";
        }

        throw new Error("Invalid type.");
    }

    private getDeclaration(node: CstNode): string {
        if (node.children.Var) {
            return "var";
        }

        if (node.children.Const) {
            return "const";
        }

        throw new Error("Invalid declaration.");
    }

    public getVariables(): Variable[] {
        return Array.from(this.variables.values());
    }

    public visitExpressionStatement(node: CstNode) {
        this.inferType(node.children.expression?.[0] as CstNode);
    }

    private isValueAssignableTo(type: string, valueNode: CstNode, isNullable: boolean): boolean {
        const expression = valueNode.children.expression?.[0] as CstNode;
        const valueType = this.inferType(expression);
        if (valueType === "null") return isNullable;
        return valueType === type || (type === "double" && valueType === "integer");
    }

    private inferType(node: CstNode): string {
        if (node.name === "expression") return this.inferType(node.children.orExpression?.[0] as CstNode);
        if (node.name === "orExpression" || node.name === "andExpression") {
            const operands = Object.values(node.children).flat().filter(child => !("image" in child)) as CstNode[];
            const types = operands.map(operand => this.inferType(operand));
            const operator = node.name === "orExpression" ? "Or" : "And";
            if (!node.children[operator]) return types[0] as string;
            if (types.some(type => type !== "boolean")) {
                throw new Error(`Operator '${node.name === "orExpression" ? "or" : "and"}' requires boolean operands.`);
            }
            return "boolean";
        }
        if (node.name === "equalityExpression" || node.name === "comparisonExpression") {
            const operands = Object.values(node.children).flat().filter(child => !("image" in child)) as CstNode[];
            const types = operands.map(operand => this.inferType(operand));
            if (types.length > 1) {
                for (let index = 1; index < types.length; index++) {
                    const left = types[index - 1] as string;
                    const right = types[index] as string;
                    if (this.isNumeric(left) && this.isNumeric(right)) continue;
                    if (left !== right) throw new Error("Comparison operands must have compatible types.");
                }
                return "boolean";
            }
            return types[0] as string;
        }
        if (node.name === "power") {
            const left = this.inferType(node.children.unary?.[0] as CstNode);
            const rightNode = node.children.power?.[0] as CstNode | undefined;
            if (!rightNode) return left;
            const right = this.inferType(rightNode);
            if (!this.isNumeric(left) || !this.isNumeric(right)) {
                throw new Error("Arithmetic operators require integer or double operands.");
            }
            return left === "double" || right === "double" ? "double" : "integer";
        }
        if (node.name === "sum" || node.name === "product") {
            const children = node.children;
            const terms = (children.product ?? children.power) as CstNode[];
            let result = this.inferType(terms[0] as CstNode);
            for (let index = 1; index < terms.length; index++) {
                const right = this.inferType(terms[index] as CstNode);
                if (node.name === "sum" && children.ConcatOperator) {
                    if (result !== "string" || right !== "string") throw new Error("Concatenation requires string operands.");
                    result = "string";
                    continue;
                }
                if (!this.isNumeric(result) || !this.isNumeric(right)) {
                    throw new Error("Arithmetic operators require integer or double operands.");
                }
                if (node.name === "product" && children.Div) result = "double";
                else if (result === "double" || right === "double") result = "double";
            }
            return result;
        }
        if (node.name === "unary") {
            const valueType = this.inferType(node.children.primary?.[0] as CstNode);
            if (node.children.Minus && !this.isNumeric(valueType)) {
                throw new Error("Unary '-' requires an integer or double operand.");
            }
            return valueType;
        }
        if (node.name !== "primary") {
            const t = node as unknown as IToken;
            if (t.tokenType.name !== "Identifier") {
                throw new Error("Invalid expression.");
            } else {}
        }
        
        const children = node.children;

        if (children.Increment || children.Decrement) {
            const operand = { ...node, children: Object.fromEntries(Object.entries(children).filter(([key]) => key !== "Increment" && key !== "Decrement")) } as CstNode;
            const type = this.inferType(operand);
            if (!this.isNumeric(type)) throw new Error("Increment and decrement require a numeric variable.");
            return type;
        }

        if (children.Integer) return "integer";
        if (children.Double) return "double";
        if (children.StringLiteral) return "string";
        if (children.True || children.False) return "boolean";
        if (children.CharacterLiteral) return "char";
        if (children.Null) return "null";
        if (children.Object) return "obj";
        if (children.Dot) {
            const identifier = children.Identifier?.[0] as IToken | undefined;

            if (!identifier) {
                throw new Error("Invalid object access.");
            }

            const path = [
                identifier.image,
                ...(children.Child ?? []).map(
                    child => (child as IToken).image
                )
            ].join(".");

            const variable = this.variables.get(path);

            if (!variable) {
                throw new Error(`Variable '${path}' has not been declared.`);
            }

            return variable.type;
        }
        if (children.expression) return this.inferType(children.expression[0] as CstNode);
        const identifier = children.Identifier?.[0] as IToken | undefined;
        if (!identifier) throw new Error("Invalid expression.");
        const variable = this.variables.get(identifier.image);
        if (!variable) throw new Error(`Variable '${identifier.image}' has not been declared.`);
        if (variable.value === "null") throw new Error("Null can't be used in expressions.");
        return variable.type;
    }

    private isNumeric(type: string): boolean {
        return type === "integer" || type === "double";
    }

    private describeExpression(node: CstNode): string {
        const tokens = this.collectTokens(node);
        return tokens.map(token => token.image).join(" ");
    }

    private collectTokens(node: CstNode): IToken[] {
        return Object.values(node.children).flatMap(children => children.flatMap(child =>
            "image" in child ? [child as IToken] : this.collectTokens(child as CstNode)
        )).sort((left, right) => left.startOffset - right.startOffset);
    }

    private startOffset(node: CstNode): number {
        return this.collectTokens(node)[0]?.startOffset ?? Number.MAX_SAFE_INTEGER;
    }

    public getVariableList(): Map<string, Variable> {
        return this.variables;
    }
}
