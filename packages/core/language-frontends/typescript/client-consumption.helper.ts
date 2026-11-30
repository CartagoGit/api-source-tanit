import { getBindingIdentifiers, isFunction, traverse } from "@babel/types";
import type {
  CallExpression,
  ImportDeclaration,
  Node,
  ObjectExpression,
  OptionalCallExpression,
  Program,
  TraversalAncestors,
} from "@babel/types";

import { SUPPORTED_METHODS } from "../../../contracts/constants/core/postman.constant.js";
import type {
  ClientResponseType,
  ClientUnresolvedReason,
  IClientResponseExpectation,
  IAngularClientTemplateOwner,
  IClientConsumptionOptions,
  IClientScriptBlock,
  IClientUsage,
  IVueClientScript,
} from "../../../contracts/interfaces/core/client-consumption.interface.js";
import type { ILocation } from "../../../contracts/interfaces/language-ir/location.interface.js";
import { collectMethodCallsFromProgram } from "../../language-ir/collect-method-calls.helper.js";
import { offsetToPosition } from "../../language-ir/scanner-bridge.helper.js";
import { parseWithProgram } from "./typescript.parser.js";

interface ICachedProgram {
  readonly program: Program;
  readonly errors?: readonly unknown[];
}

interface IBinding {
  readonly node: Node;
  readonly init?: Node;
  readonly source?: string;
  readonly axios?: boolean;
}

interface IScope {
  readonly node?: Node;
  readonly parent?: IScope;
  readonly bindings: Map<string, IBinding[]>;
  readonly functionBoundary: boolean;
}

interface ICallSite {
  readonly node: CallExpression | OptionalCallExpression;
  readonly scope: IScope;
  readonly neighbors?: { readonly previous?: Node; readonly next?: Node };
}

interface IRequest {
  readonly jsonBody?: string;
  readonly url?: Node;
  readonly method?: string;
  readonly reason?: ClientUnresolvedReason;
}

interface IWriteSite {
  readonly target: Node;
  readonly scope: IScope;
}

function bindings(scope: IScope | undefined, name: string): readonly IBinding[] {
  for (let current = scope; current; current = current.parent) {
    const found = current.bindings.get(name);
    if (found) return found;
  }
  return [];
}

function bind(scope: IScope, name: string, binding: IBinding): void {
  const found = scope.bindings.get(name) ?? [];
  found.push(binding);
  scope.bindings.set(name, found);
}

function isModuleRequire(node: Node | undefined, source: string): boolean {
  return node?.type === "CallExpression" &&
    node.callee.type === "Identifier" && node.callee.name === "require" &&
    node.arguments.length === 1 &&
    node.arguments[0]?.type === "StringLiteral" && node.arguments[0].value === source;
}

function bindPattern(scope: IScope, pattern: Node, binding: IBinding): void {
  const target = pattern.type === "TSParameterProperty" ? pattern.parameter : pattern;
  for (const name of Object.keys(getBindingIdentifiers(target))) bind(scope, name, binding);
}

function bindImports(node: ImportDeclaration, scope: IScope, axiosNames: Set<string>): void {
  if (node.importKind === "type") return;
  for (const specifier of node.specifiers) {
    if (specifier.type === "ImportSpecifier" && specifier.importKind === "type") continue;
    const axios = node.source.value === "axios" && (
      specifier.type !== "ImportSpecifier" ||
      (specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value) === "default"
    );
    bind(scope, specifier.local.name, { node: specifier, source: node.source.value, axios });
    if (axios) axiosNames.add(specifier.local.name);
  }
}

function registerDeclarations(node: Node, scope: IScope, axiosNames: Set<string>): void {
  switch (node.type) {
    case "ImportDeclaration":
      bindImports(node, scope, axiosNames);
      break;
    case "FunctionDeclaration":
    case "ClassDeclaration":
    case "TSDeclareFunction":
    case "TSEnumDeclaration":
    case "TSModuleDeclaration":
      if (node.id?.type === "Identifier") bind(scope, node.id.name, { node });
      break;
    case "TSImportEqualsDeclaration":
      if (node.importKind !== "type") bind(scope, node.id.name, { node });
      break;
    case "VariableDeclaration": {
      let target = scope;
      while (node.kind === "var" && !target.functionBoundary && target.parent) target = target.parent;
      for (const declaration of node.declarations) {
        const init = node.kind === "const" && declaration.id.type === "Identifier"
          ? declaration.init ?? undefined
          : undefined;
        bindPattern(target, declaration.id, { node: declaration, init });
        if (declaration.id.type === "Identifier" && isModuleRequire(init, "axios")) {
          axiosNames.add(declaration.id.name);
        }
      }
      break;
    }
  }
}

function statementNeighbors(ancestors: TraversalAncestors): ICallSite["neighbors"] {
  const statement = ancestors.at(-1);
  const block = ancestors.at(-2);
  if (statement?.node.type !== "ExpressionStatement" || block?.key !== "body" || block.index === undefined) return;
  if (block.node.type !== "Program" && block.node.type !== "BlockStatement") return;
  return { previous: block.node.body[block.index - 1], next: block.node.body[block.index + 1] };
}

function writtenTarget(node: Node): Node | undefined {
  if (node.type === "AssignmentExpression") return node.left;
  if (node.type === "UpdateExpression") return node.argument;
  return undefined;
}

function writesGlobalSlot(target: Node, name: string): boolean {
  if (target.type !== "MemberExpression") return Object.hasOwn(getBindingIdentifiers(target), name);
  const property = target.property;
  return target.object.type === "Identifier" && ["window", "globalThis", "self"].includes(target.object.name) &&
    (target.computed ? property.type === "StringLiteral" && property.value === name
      : property.type === "Identifier" && property.name === name);
}

interface IAngularJsRegistration {
  readonly module: Node;
  readonly scope: IScope;
  readonly httpParameters: readonly Node[];
}

function angularJsRegistration(
  node: Node,
  ancestors: TraversalAncestors,
  scope: IScope,
): IAngularJsRegistration | undefined {
  if (node.type !== "FunctionExpression" && node.type !== "ArrowFunctionExpression") return;
  const annotation = ancestors.at(-1)?.node;
  const call = ancestors.at(-2)?.node;
  if (annotation?.type !== "ArrayExpression" || annotation.elements.at(-1) !== node ||
    annotation.elements.length !== node.params.length + 1 || call?.type !== "CallExpression" || call.optional) return;
  const callee = call.callee;
  if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return;
  const registration = callee.property.name;
  if (registration === "run") {
    if (call.arguments.length !== 1 || call.arguments[0] !== annotation) return;
  } else {
    if (!["controller", "service", "factory", "directive", "filter"].includes(registration) ||
      call.arguments.length !== 2 || !staticString(call.arguments[0], scope) || call.arguments[1] !== annotation) return;
    if ((registration === "controller" || registration === "service") && node.type !== "FunctionExpression") return;
  }
  const tokens = annotation.elements.slice(0, -1);
  if (!tokens.every((token) => token?.type === "StringLiteral")) return;
  const httpParameters = node.params.filter((parameter, index) =>
    parameter.type === "Identifier" &&
    tokens[index]?.type === "StringLiteral" && tokens[index].value === "$http");
  return httpParameters.length ? { module: callee.object, scope, httpParameters } : undefined;
}

function trustedAngularJsModule(
  node: Node,
  scope: IScope,
  modified: ReadonlySet<Node>,
): boolean {
  if (node.type === "Identifier") {
    const [binding, duplicate] = bindings(scope, node.name);
    if (duplicate || !binding?.init || modified.has(binding.node) || (binding.node.end ?? Infinity) > (node.start ?? -1)) {
      return false;
    }
    const declarationScope = bindingScope(scope, node.name);
    return binding.init.type === "CallExpression" && trustedAngularJsModule(binding.init, declarationScope, modified);
  }
  if (node.type !== "CallExpression" || node.optional || node.arguments.length < 1 || node.arguments.length > 2) return false;
  const { callee } = node;
  if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" ||
    callee.property.name !== "module" || callee.object.type !== "Identifier") return false;
  const [moduleName, dependencies] = node.arguments;
  if (!staticString(moduleName, scope) || (dependencies !== undefined &&
    (dependencies.type !== "ArrayExpression" || !dependencies.elements.every((entry) => entry?.type === "StringLiteral")))) {
    return false;
  }
  const [binding, duplicate] = bindings(scope, callee.object.name);
  if (duplicate) return false;
  if (!binding) return callee.object.name === "angular";
  return binding.source === "angular" && !modified.has(binding.node) &&
    (binding.node.type === "ImportDefaultSpecifier" || binding.node.type === "ImportNamespaceSpecifier");
}

function angularJsBindingEvidence(
  registrations: readonly IAngularJsRegistration[],
  writes: readonly IWriteSite[],
): Map<Node, boolean> {
  if (registrations.length === 0) return new Map();
  const modified = new Set<Node>();
  for (const { target, scope } of writes) {
    const names = target.type === "MemberExpression" && target.object.type === "Identifier"
      ? [target.object.name] : Object.keys(getBindingIdentifiers(target));
    for (const name of names) {
      for (const binding of bindings(scope, name)) modified.add(binding.node);
    }
  }
  const evidence = new Map<Node, boolean>();
  for (const { module, scope, httpParameters } of registrations) {
    if (!trustedAngularJsModule(module, scope, modified)) continue;
    for (const param of httpParameters) evidence.set(param, modified.has(param));
  }
  return evidence;
}

function callSites(
  program: Program,
  templateScopes?: IScope[],
  rootScope: IScope = { bindings: new Map(), functionBoundary: true },
  axiosNames = new Set<string>(),
  hoisted?: ReadonlySet<Node>,
): {
  sites: ICallSite[];
  axiosNames: Set<string>;
  nativeXhrModified: boolean;
  angularJsGlobalModified: boolean;
  angularJsBindings: ReadonlyMap<Node, boolean>;
  writes?: readonly IWriteSite[];
} {
  const sites: ICallSite[] = [];
  const angularJsRegistrations: IAngularJsRegistration[] = [];
  const writes: IWriteSite[] = [];
  let nativeXhrModified = false;
  let angularJsGlobalModified = false;
  let scope = rootScope;

  traverse(program, {
    enter(node, ancestors) {
      const target = writtenTarget(node);
      if (target) {
        writes.push({ target, scope });
        nativeXhrModified ||= writesGlobalSlot(target, "XMLHttpRequest");
        angularJsGlobalModified ||= writesGlobalSlot(target, "angular");
      }
      if (node.type === "UnaryExpression" && node.operator === "delete") {
        writes.push({ target: node.argument, scope });
      }
      if (!hoisted?.has(node)) registerDeclarations(node, scope, axiosNames);
      const functionBoundary = isFunction(node) || node.type === "StaticBlock" || node.type === "TSModuleBlock";
      const block = ["BlockStatement", "CatchClause", "ClassDeclaration", "ClassExpression", "ForStatement",
        "ForInStatement", "ForOfStatement", "SwitchStatement"].includes(node.type);
      if (functionBoundary || block) {
        scope = { node, parent: scope, bindings: new Map(), functionBoundary };
        if (node.type === "ClassDeclaration" || node.type === "ClassExpression") templateScopes?.push(scope);
      }

      if (isFunction(node)) {
        const registration = angularJsRegistration(node, ancestors, scope.parent ?? scope);
        if (registration) angularJsRegistrations.push(registration);
        for (const param of node.params) bindPattern(scope, param, { node: param });
        if (node.type === "FunctionExpression" && node.id) bind(scope, node.id.name, { node });
      }
      if (node.type === "ClassExpression" && node.id) bind(scope, node.id.name, { node });
      if (node.type === "CatchClause" && node.param) bindPattern(scope, node.param, { node: node.param });
      if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
        const callee = node.callee;
        const possibleXhr = callee.type === "MemberExpression" && callee.object.type === "Identifier" &&
          (callee.computed || (callee.property.type === "Identifier" && callee.property.name === "open"));
        sites.push({ node, scope, neighbors: possibleXhr ? statementNeighbors(ancestors) : undefined });
      }
    },
    exit(node) {
      if (scope.node === node && scope.parent) scope = scope.parent;
    },
  });
  angularJsGlobalModified ||= writes.some(({ target, scope }) => {
    if (target.type !== "MemberExpression" || target.object.type !== "Identifier" ||
      target.object.name !== "angular" || bindings(scope, "angular").length > 0) return false;
    const property = !target.computed && target.property.type === "Identifier"
      ? target.property.name : staticString(target.property, scope);
    return property === "module";
  });
  const angularJsBindings = angularJsGlobalModified ? new Map<Node, boolean>()
    : angularJsBindingEvidence(angularJsRegistrations, writes);
  return { sites, axiosNames, nativeXhrModified, angularJsGlobalModified, angularJsBindings, writes };
}

function bindingScope(scope: IScope, name: string): IScope {
  let owner = scope;
  while (!owner.bindings.has(name) && owner.parent) owner = owner.parent;
  return owner;
}

function unwrap(node: Node | undefined): Node | undefined {
  while (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression" ||
    node?.type === "TSNonNullExpression" || node?.type === "TSTypeAssertion" ||
    node?.type === "ParenthesizedExpression") {
    node = node.expression;
  }
  return node;
}

function staticString(expression: Node | undefined, scope: IScope, depth = 0): string | undefined {
  const node = unwrap(expression);
  if (!node || depth > 24) return undefined;
  if (node.type === "StringLiteral") return node.value;
  if (node.type === "Identifier") {
    const found = bindings(scope, node.name);
    const binding = found[0];
    if (found.length !== 1 || !binding?.init || (binding.node.end ?? Infinity) > (node.start ?? -1)) {
      return undefined;
    }
    // Resolve the initializer in its declaration scope, where its identifiers are bound.
    return staticString(binding.init, bindingScope(scope, node.name), depth + 1);
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    const left = staticString(node.left, scope, depth + 1);
    const right = staticString(node.right, scope, depth + 1);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (node.type === "TemplateLiteral") {
    let result = "";
    for (const [index, quasi] of node.quasis.entries()) {
      if (quasi.value.cooked == null) return undefined;
      result += quasi.value.cooked;
      if (index === node.expressions.length) break;
      const value = staticString(node.expressions[index], scope, depth + 1);
      if (value === undefined) return undefined;
      result += value;
    }
    return result;
  }
  return undefined;
}

function objectFields(node: ObjectExpression, scope: IScope, unique = false): Map<string, Node> | undefined {
  const fields = new Map<string, Node>();
  for (const property of node.properties) {
    if (property.type !== "ObjectProperty") return undefined;
    const key = !property.computed && property.key.type === "Identifier"
      ? property.key.name
      : staticString(property.key, scope);
    if (key === undefined || key === "__proto__" || (unique && fields.has(key))) return undefined;
    fields.set(key, property.value);
  }
  return fields;
}

function optionsFields(node: Node | undefined, scope: IScope, unique = false): Map<string, Node> | undefined {
  const value = unwrap(node);
  if (!value || (value.type === "Identifier" && value.name === "undefined" &&
    bindings(scope, "undefined").length === 0)) return new Map();
  return value.type === "ObjectExpression" ? objectFields(value, scope, unique) : undefined;
}

function requestMethod(node: Node | undefined, scope: IScope): string | undefined {
  if (!node) return "GET";
  const method = staticString(node, scope)?.toUpperCase();
  return method && /^[!#$%&'*+.^_`|~0-9A-Z-]+$/u.test(method) ? method : undefined;
}

function isNamedImport(
  node: Node | undefined,
  scope: IScope,
  source: string,
  exported: string,
): boolean {
  if (node?.type !== "Identifier") return false;
  const active = bindings(scope, node.name);
  if (active.length !== 1) return false;
  const [binding] = active;
  if (binding?.source !== source || binding.node.type !== "ImportSpecifier") return false;
  const { imported } = binding.node;
  return (imported.type === "Identifier" ? imported.name : imported.value) === exported;
}

function isAngularHttpClient(node: Node | undefined, scope: IScope): boolean {
  return isNamedImport(node, scope, "@angular/common/http", "HttpClient");
}

function angularMemberNames(scope: IScope): ReadonlySet<string> {
  const owner = scope.node;
  const clients = new Set<string>();
  if (owner?.type !== "ClassDeclaration" && owner?.type !== "ClassExpression") return clients;
  for (const member of owner.body.body) {
    if (member.type === "ClassProperty" && !member.static && !member.computed &&
      member.key.type === "Identifier" && member.value?.type === "CallExpression" &&
      member.value.arguments.length === 1 &&
      isNamedImport(member.value.callee, scope, "@angular/core", "inject") &&
      isAngularHttpClient(member.value.arguments[0], scope)) {
      clients.add(member.key.name);
    }
    if (member.type !== "ClassMethod" || member.kind !== "constructor") continue;
    for (const param of member.params) {
      if (param.type !== "TSParameterProperty" || param.decorators?.length) continue;
      const { parameter } = param;
      if (parameter.type !== "Identifier" || parameter.decorators?.length) continue;
      const annotation = parameter.typeAnnotation;
      if (annotation?.type !== "TSTypeAnnotation" || annotation.typeAnnotation.type !== "TSTypeReference") continue;
      const { typeName } = annotation.typeAnnotation;
      if (typeName.type === "Identifier" && owner.typeParameters?.type === "TSTypeParameterDeclaration" &&
        owner.typeParameters.params.some(({ name }) => name === typeName.name)) continue;
      if (isAngularHttpClient(typeName, scope)) clients.add(parameter.name);
    }
  }
  return clients;
}

/** Only an instance method and its lexical arrows prove the meaning of `this`. */
function angularInstanceScope(site: ICallSite): IScope | undefined {
  const callStart = site.node.start;
  for (let current: IScope | undefined = site.scope; current; current = current.parent) {
    const node = current.node;
    if (node?.type === "ClassMethod" || node?.type === "ClassPrivateMethod") {
      if (node.static || callStart == null || node.body.start == null || node.body.end == null ||
        callStart < node.body.start || callStart >= node.body.end) return undefined;
      return current.parent;
    }
    if (current.functionBoundary && node?.type !== "ArrowFunctionExpression") return undefined;
  }
  return undefined;
}

function angularMemberCall(
  site: ICallSite,
  cache: Map<IScope, ReadonlySet<string>>,
): { member?: string; callee: string } | undefined {
  const { callee } = site.node;
  if (callee.type !== "MemberExpression" && callee.type !== "OptionalMemberExpression") return undefined;
  const receiver = callee.object;
  if ((receiver.type !== "MemberExpression" && receiver.type !== "OptionalMemberExpression") ||
    receiver.object.type !== "ThisExpression") return undefined;

  const scope = angularInstanceScope(site);
  if (!scope) return undefined;
  let clients = cache.get(scope);
  if (!clients) {
    clients = angularMemberNames(scope);
    cache.set(scope, clients);
  }
  const propertyName = receiver.computed ? staticString(receiver.property, site.scope)
    : receiver.property.type === "Identifier" ? receiver.property.name : undefined;
  if (propertyName === undefined || !clients.has(propertyName)) return undefined;
  const member = callee.computed ? staticString(callee.property, site.scope)
    : callee.property.type === "Identifier" ? callee.property.name : undefined;
  return { member, callee: member === undefined ? `this.${propertyName}` : `this.${propertyName}.${member}` };
}

function collectAngularTemplates(
  scopes: readonly IScope[],
  collect: (owner: IAngularClientTemplateOwner) => void,
): void {
  for (const scope of scopes) {
    const node = scope.node;
    if (node?.type !== "ClassDeclaration" && node?.type !== "ClassExpression") continue;
    for (const decorator of node.decorators ?? []) {
      const expression = decorator.expression;
      if (expression.type !== "CallExpression" || expression.arguments.length !== 1 ||
        !isNamedImport(expression.callee, scope, "@angular/core", "Component")) continue;
      const [metadata] = expression.arguments;
      if (metadata?.type !== "ObjectExpression") continue;
      const fields = objectFields(metadata, scope);
      const template = fields?.get("templateUrl");
      if (template?.type !== "StringLiteral" || fields?.has("template")) continue;
      collect({ templateUrl: template.value, members: angularMemberNames(scope) });
    }
  }
}

/** HTTP shorthand methods on Angular HttpClient. */
export function isAngularHttpVerb(member: string): boolean {
  return ["get", "post", "put", "patch", "delete", "head", "options"].includes(member);
}

/** Fetch body evidence is limited to a literal JSON string and an explicit static media type. */
function fetchJsonBody(fields: ReadonlyMap<string, Node>, scope: IScope): string | undefined {
  const body = unwrap(fields.get("body"));
  if (body?.type !== "StringLiteral" || body.value.length > 65_536) return undefined;
  const headers = optionsFields(fields.get("headers"), scope);
  if (!headers) return undefined;
  const contentTypes = [...headers].filter(([name]) => name.toLowerCase() === "content-type");
  if (contentTypes.length !== 1) return undefined;
  const value = staticString(contentTypes[0]?.[1], scope)?.trim();
  return /^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?$/iu.test(value ?? "") ? body.value : undefined;
}

function xhrReceiver(node: Node, name: "open" | "send", scope: IScope): string | undefined {
  if (node.type !== "CallExpression" || node.optional || node.callee.type !== "MemberExpression") return;
  const { object, property, computed } = node.callee;
  const member = !computed && property.type === "Identifier" ? property.name : staticString(property, scope);
  return object.type === "Identifier" && member === name ? object.name : undefined;
}

function literalXhrArgument(node: Node, scope: IScope): boolean {
  const value = unwrap(node);
  return value?.type === "NullLiteral" || value?.type === "BooleanLiteral" || staticString(node, scope) !== undefined;
}

/** Prove a direct declaration, initialization and send in adjacent statements. */
function xhrCall(site: ICallSite, nativeXhrModified: boolean): {
  recognizer: "xml-http-request"; callee: string; member?: string; reason?: ClientUnresolvedReason;
} | undefined {
  const { node, scope, neighbors } = site;
  const receiver = xhrReceiver(node, "open", scope);
  if (receiver === undefined) return;
  const [binding, duplicate] = bindings(scope, receiver);
  const declaration = binding?.node;
  if (duplicate || declaration?.type !== "VariableDeclarator" || declaration.id.type !== "Identifier") return;
  const initializer = unwrap(declaration.init ?? undefined);
  if (initializer?.type !== "NewExpression" || initializer.callee.type !== "Identifier" ||
    initializer.callee.name !== "XMLHttpRequest" || initializer.arguments.length !== 0) return;

  const recognized = { recognizer: "xml-http-request" as const, callee: `${receiver}.open` };
  if (nativeXhrModified || bindings(scope, "XMLHttpRequest").length > 0) {
    return { ...recognized, reason: "shadowed-client" };
  }
  const { previous, next } = neighbors ?? {};
  const send = next?.type === "ExpressionStatement" ? next.expression : undefined;
  if (previous?.type !== "VariableDeclaration" || previous.declarations.length !== 1 ||
    previous.declarations[0] !== declaration || send?.type !== "CallExpression" ||
    xhrReceiver(send, "send", scope) !== receiver || send.arguments.length > 1 ||
    !send.arguments.every((argument) => literalXhrArgument(argument, scope))) {
    return { ...recognized, reason: "uncertain-lifecycle" };
  }
  return recognized;
}

function angularJsCall(site: ICallSite, evidence: ReadonlyMap<Node, boolean>): {
  recognizer: "angularjs-http"; callee: string; member?: string; reason?: ClientUnresolvedReason;
} | undefined {
  if (evidence.size === 0 || site.node.type !== "CallExpression" || site.node.optional) return;
  const { callee } = site.node;
  const receiver = callee.type === "MemberExpression" ? callee.object : callee;
  if (receiver.type !== "Identifier") return;
  const [binding, duplicate] = bindings(site.scope, receiver.name);
  if (duplicate || !binding || !evidence.has(binding.node)) return;

  const member = callee.type !== "MemberExpression" ? undefined
    : !callee.computed && callee.property.type === "Identifier" ? callee.property.name
      : staticString(callee.property, site.scope);
  const reason = evidence.get(binding.node) ? "shadowed-client"
    : callee.type === "MemberExpression" && member === undefined ? "unsupported-call" : undefined;
  return {
    recognizer: "angularjs-http",
    callee: member ? `${receiver.name}.${member}` : receiver.name,
    member, reason,
  };
}

const JQUERY_REQUESTS = ["ajax", "get", "post"];
const JQUERY_CONFIGURATION = ["ajaxSetup", "ajaxPrefilter", "ajaxTransport"];
const JQUERY_DATA_TYPES = ["json", "text", "html", "xml"];
type ClientAliases = IClientConsumptionOptions["aliases"];

function jqueryReceiver(node: Node | undefined, scope: IScope, aliases: ClientAliases, depth = 0): boolean {
  const receiver = unwrap(node);
  if (receiver?.type !== "Identifier" || depth > 24) return false;
  const [binding, duplicate] = bindings(scope, receiver.name);
  if (duplicate) return false;
  if (!binding) {
    const declarations = aliases?.filter(({ receiver: name }) => name === receiver.name);
    return !!declarations?.length && declarations.every(({ kind, source }) => kind === "jquery" && source === undefined);
  }
  if (binding.source === "jquery" &&
      (binding.node.type === "ImportDefaultSpecifier" || isNamedImport(receiver, scope, "jquery", "default"))) return true;
  if (!binding.init || (binding.node.end ?? Infinity) > (receiver.start ?? -1)) return false;
  const owner = bindingScope(scope, receiver.name);
  if (isModuleRequire(binding.init, "jquery")) return bindings(owner, "require").length === 0;
  return jqueryReceiver(binding.init, owner, aliases, depth + 1);
}

function jqueryMember(node: Node, scope: IScope) {
  if (node.type !== "MemberExpression" && node.type !== "OptionalMemberExpression") return undefined;
  if (node.object.type !== "Identifier") return undefined;
  const member = node.computed ? staticString(node.property, scope)
    : node.property.type === "Identifier" ? node.property.name : undefined;
  return { receiver: node.object, member };
}

function jqueryModified(sites: readonly ICallSite[], writes: readonly IWriteSite[], aliases: ClientAliases): boolean {
  const ambient = aliases?.filter(({ kind, source }) => kind === "jquery" && source === undefined) ?? [];
  return writes.some(({ target, scope }) => {
    let root = target;
    while (root.type === "MemberExpression" && root.object.type === "MemberExpression") root = root.object;
    const member = jqueryMember(root, scope);
    if (member && (member.member === undefined || member.member === "ajaxSettings" ||
        JQUERY_REQUESTS.includes(member.member) || JQUERY_CONFIGURATION.includes(member.member)) &&
        jqueryReceiver(member.receiver, scope, aliases)) return true;
    if (Object.keys(getBindingIdentifiers(target)).some((name) =>
      bindings(scope, name).some(({ init }) => init && (isModuleRequire(init, "jquery") ||
        jqueryReceiver(init, bindingScope(scope, name), aliases))))) return true;
    return ambient.some(({ receiver }) => writesGlobalSlot(target, receiver));
  }) || sites.some(({ node, scope }) => {
    const member = jqueryMember(node.callee, scope);
    return member?.member !== undefined && JQUERY_CONFIGURATION.includes(member.member) &&
      jqueryReceiver(member.receiver, scope, aliases);
  });
}

function jqueryCall(site: ICallSite, aliases: ClientAliases, modified: boolean): {
  recognizer: "jquery-ajax"; callee: string; member?: string; reason?: ClientUnresolvedReason;
} | undefined {
  const { node, scope } = site;
  const target = jqueryMember(node.callee, scope);
  if (!target || (target.member !== undefined && !JQUERY_REQUESTS.includes(target.member))) return;
  const { receiver, member } = target;
  const configured = aliases?.filter(({ receiver: name }) => name === receiver.name);
  const valid = jqueryReceiver(receiver, scope, aliases);
  const outer = bindingScope(scope, receiver.name).parent;
  const shadowed = !valid && outer && jqueryReceiver(receiver, outer, aliases);
  const defaultSpelling = !configured?.length && member === "ajax" && ["$", "jQuery"].includes(receiver.name);
  const declaredRequire = bindings(scope, receiver.name).some(({ init }) => isModuleRequire(init, "jquery"));
  if (!valid && !shadowed && !defaultSpelling && !declaredRequire &&
      !configured?.some(({ kind }) => kind === "jquery")) return;

  let reason: ClientUnresolvedReason | undefined;
  if (!valid) reason = bindings(scope, receiver.name).length ? "shadowed-client" : "unresolved-alias";
  else if (modified) reason = "unknown-options";
  else if (!member || node.type === "OptionalCallExpression" || node.callee.type === "OptionalMemberExpression") {
    reason = "unsupported-call";
  }
  return { recognizer: "jquery-ajax", callee: member ? receiver.name + "." + member : receiver.name, member, reason };
}

function jqueryRequest(site: ICallSite, member: string | undefined): IRequest {
  const { node, scope } = site;
  const [first, second, third, fourth] = node.arguments;
  if (!first || node.arguments.some((argument) => argument.type === "SpreadElement")) {
    return { reason: "unknown-options" };
  }
  if (member === "get" || member === "post") {
    const data = unwrap(second);
    const callback = unwrap(third);
    const definiteData = data && ["ObjectExpression", "ArrayExpression", "StringLiteral",
      "NumericLiteral", "BooleanLiteral", "NullLiteral"].includes(data.type);
    const definiteCallback = callback && (isFunction(callback) || callback.type === "NullLiteral");
    // With the data argument omitted, jQuery shifts the callback and data type.
    const dataType = fourth ?? (definiteData || definiteCallback ? undefined : third);
    if (node.arguments.length > 4 || unwrap(first)?.type === "ObjectExpression" ||
        dataType !== undefined && !JQUERY_DATA_TYPES.includes(staticString(dataType, scope) ?? "")) {
      return { reason: "unknown-options" };
    }
    return {
      url: first,
      method: member.toUpperCase(),
      reason: jqueryJsonpPlaceholder(first, scope) || jqueryJsonpPlaceholder(second, scope) ? "unsupported-call" : undefined,
    };
  }
  const configOnly = unwrap(first)?.type === "ObjectExpression";
  const fields = optionsFields(configOnly ? first : second, scope, true);
  const url = configOnly ? fields?.get("url") : first;
  if (!fields || !url || (configOnly ? second !== undefined : node.arguments.length > 2 || fields.has("url")) ||
      ["beforeSend", "jsonp", "jsonpCallback", "xhr"].some((key) => fields.has(key))) {
    return { url, reason: "unknown-options" };
  }
  const dataType = fields.get("dataType");
  if (dataType && !JQUERY_DATA_TYPES.includes(staticString(dataType, scope) ?? "")) return { url, reason: "unknown-options" };
  const explicitMethod = fields.get("method");
  const legacyMethod = fields.get("type");
  const method = requestMethod(explicitMethod ?? legacyMethod, scope);
  if (explicitMethod && legacyMethod && method !== requestMethod(legacyMethod, scope)) {
    return { url, reason: "unknown-options" };
  }
  if (jqueryJsonpPlaceholder(url, scope) || jqueryJsonpPlaceholder(fields.get("data"), scope) ||
      (method && ["CONNECT", "TRACE", "TRACK"].includes(method))) {
    return { url, reason: "unsupported-call" };
  }
  return { url, method, reason: method ? undefined : "dynamic-method" };
}

function jqueryJsonpPlaceholder(value: Node | undefined, scope: IScope): boolean {
  return /=\?(?=&|$)|\?\?/u.test(staticString(value, scope) ?? "");
}

function request(
  site: ICallSite,
  recognizer: IClientUsage["evidence"]["recognizer"],
  member?: string,
  observeJson = false,
): IRequest {
  const [first, second, third] = site.node.arguments;
  const { scope } = site;
  if (first?.type === "SpreadElement") return { reason: "unknown-options" };
  if (recognizer === "jquery-ajax") return jqueryRequest(site, member);

  if (recognizer === "xml-http-request") {
    const { arguments: args } = site.node;
    const options = args.slice(2);
    if (!first || !second || second.type === "SpreadElement" || args.length > 5 ||
      (third !== undefined && unwrap(third)?.type !== "BooleanLiteral") ||
      !options.slice(1).every((argument) => unwrap(argument)?.type === "NullLiteral" ||
        staticString(argument, scope) !== undefined)) {
      return { reason: "unknown-options" };
    }
    const method = requestMethod(first, scope);
    if (method && ["CONNECT", "TRACE", "TRACK"].includes(method)) return { reason: "unsupported-call" };
    return { url: second, method, reason: method ? undefined : "dynamic-method" };
  }

  if (recognizer === "fetch") {
    const fields = optionsFields(second, scope);
    if (!fields) return { url: first, reason: "unknown-options" };
    const method = requestMethod(fields.get("method"), scope);
    const mode = fields.get("mode");
    const jsonBody = observeJson && method && ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method) &&
      (!mode || ["cors", "same-origin"].includes(staticString(mode, scope) ?? ""))
      ? fetchJsonBody(fields, scope)
      : undefined;
    return { url: first, method, jsonBody, reason: method ? undefined : "dynamic-method" };
  }

  const verb = member?.toUpperCase();
  if (recognizer === "angularjs-http") {
    const { arguments: args } = site.node;
    if (member === undefined) {
      const fields = optionsFields(first, scope);
      const url = fields?.get("url");
      if (args.length !== 1 || !url) return { reason: "unknown-options" };
      const method = requestMethod(fields?.get("method"), scope);
      return { method, url, reason: method ? undefined : "dynamic-method" };
    }
    if (!["get", "head", "post", "put", "patch", "delete"].includes(member)) return { reason: "unsupported-call" };
    const withData = ["post", "put", "patch"].includes(member);
    const options = withData ? third : second;
    if (!first || args.length > (withData ? 3 : 2) || second?.type === "SpreadElement" || !optionsFields(options, scope)) {
      return { url: first, reason: "unknown-options" };
    }
    return { url: first, method: verb };
  }
  if (recognizer === "angular-http-client") {
    if (member === "request") {
      if (second === undefined) return { reason: "unsupported-call" };
      if (second.type === "SpreadElement") return { reason: "unknown-options" };
      const method = requestMethod(first, scope);
      return { url: second, method, reason: method ? undefined : "dynamic-method" };
    }
    if (member !== undefined && isAngularHttpVerb(member)) {
      return { url: first, method: verb };
    }
    return { reason: "unsupported-call" };
  }
  if (member !== undefined && member !== "request") {
    if (!SUPPORTED_METHODS.some((method) => method !== "ALL" && method.toLowerCase() === member)) {
      return { reason: "unsupported-call" };
    }
    if (recognizer === "configured-alias") return { url: first, method: verb };
    const options = ["post", "put", "patch"].includes(member) ? third : second;
    if (second?.type === "SpreadElement") return { url: first, method: verb, reason: "unknown-options" };
    const fields = optionsFields(options, scope);
    if (!fields || fields.has("baseURL") || fields.has("adapter")) {
      return { url: first, method: verb, reason: "unknown-options" };
    }
    return { url: first, method: verb };
  }

  if (recognizer === "configured-alias") return { reason: "unsupported-call" };
  const object = unwrap(first);
  const configOnly = object?.type === "ObjectExpression";
  if (!configOnly && second === undefined && staticString(first, scope) === undefined &&
    object && object.type !== "TemplateLiteral" && object.type !== "BinaryExpression") {
    return { reason: "unknown-options" };
  }
  const fields = optionsFields(configOnly ? first : second, scope);
  const url = configOnly ? fields?.get("url") : first;
  if (!fields || fields.has("baseURL") || fields.has("adapter") ||
    (configOnly ? second !== undefined : fields.has("url"))) return { url, reason: "unknown-options" };
  const method = requestMethod(fields.get("method"), scope);
  return { url, method, reason: method ? undefined : "dynamic-method" };
}

function recognize(
  site: ICallSite,
  members: ReadonlyMap<number, ReturnType<typeof collectMethodCallsFromProgram>[number]>,
  axiosNames: ReadonlySet<string>,
  aliases: IClientConsumptionOptions["aliases"],
  angularClasses?: Map<IScope, ReadonlySet<string>>,
): { recognizer: IClientUsage["evidence"]["recognizer"]; callee: string; member?: string; reason?: ClientUnresolvedReason } | undefined {
  const { node, scope } = site;
  const callee = node.callee;
  const ir = members.get(node.start ?? -1);
  if (callee.type === "Identifier" && callee.name === "fetch") {
    return { recognizer: "fetch", callee: "fetch",
      reason: bindings(scope, "fetch").length ? "shadowed-client" : undefined };
  }
  const angular = angularClasses && angularMemberCall(site, angularClasses);
  if (angular) {
    return {
      recognizer: "angular-http-client",
      ...angular,
      reason: angular.member === undefined ? "unsupported-call" : undefined,
    };
  }
  const memberCall = callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression";
  const receiver = callee.type === "Identifier" ? callee.name : ir?.receiver;
  if (!receiver) return undefined;
  const member = memberCall
    ? callee.computed ? staticString(callee.property, scope) : ir?.method
    : undefined;
  const spelling = ir?.callee ?? receiver;
  const active = bindings(scope, receiver);
  if (axiosNames.has(receiver) || receiver === "axios") {
    const binding = active.length === 1 ? active[0] : undefined;
    const localRequire = isModuleRequire(binding?.init, "axios") &&
      bindings(bindingScope(scope, receiver), "require").length === 0 &&
      (binding?.node.end ?? Infinity) <= (node.start ?? -1);
    if (binding?.axios || localRequire) {
      return { recognizer: "axios", callee: spelling, member,
        reason: memberCall && !member ? "unsupported-call" : undefined };
    }
    // An unbound Axios spelling or a shadowed import is still useful evidence.
    return { recognizer: "axios", callee: spelling,
      reason: active.length ? "shadowed-client" : "unresolved-alias" };
  }
  const configured = aliases?.filter((alias) => alias.receiver === receiver);
  if (!configured?.length) return undefined;
  if (configured.some((alias) => alias.kind === "unsupported")) {
    return { recognizer: "configured-alias", callee: spelling, reason: "unsupported-call" };
  }
  const trusted = configured.some((alias) => alias.source === undefined
    ? active.length === 0
    : active.length === 1 && active[0]?.source === alias.source);
  return {
    recognizer: "configured-alias", callee: spelling, member,
    reason: !trusted ? "unresolved-alias" : !member ? "unsupported-call" : undefined,
  };
}

function readAxiosResponseScalar(node: Node): ClientResponseType | undefined {
  switch (node.type) {
    case "TSStringKeyword": return { kind: "string" };
    case "TSNumberKeyword": return { kind: "number" };
    case "TSBooleanKeyword": return { kind: "boolean" };
    case "TSNullKeyword": return { kind: "null" };
    case "TSLiteralType": {
      const { literal } = node;
      if (literal.type === "StringLiteral" || literal.type === "BooleanLiteral") {
        return { kind: "literal", value: literal.value };
      }
      return undefined;
    }
    default: return undefined;
  }
}

function readAxiosResponseExpectation(site: ICallSite): IClientResponseExpectation | undefined {
  const { node } = site;
  const [url, config] = node.arguments;
  if (node.type !== "CallExpression" || node.optional || node.callee.type !== "MemberExpression" ||
      node.callee.computed || node.callee.property.type !== "Identifier" || node.callee.property.name !== "get" ||
      !url || url.type === "SpreadElement" || node.arguments.length > 2) return undefined;

  const options = unwrap(config);
  if (options !== undefined) {
    if (options.type !== "ObjectExpression" || options.properties.length > 1) return undefined;
    const [option] = options.properties;
    if (option !== undefined && (option.type !== "ObjectProperty" || option.computed ||
        (option.key.type === "Identifier" ? option.key.name : option.key.type === "StringLiteral" ? option.key.value : undefined) !== "responseType" ||
        option.value.type !== "StringLiteral" || option.value.value !== "json")) return undefined;
  }

  const params = node.typeParameters?.params;
  const shape = params?.[0];
  if (params?.length !== 1 || shape?.type !== "TSTypeLiteral" || !shape.members.length ||
      shape.members.length > 64) return undefined;

  const fields = new Map<string, NonNullable<ReturnType<IClientResponseExpectation["get"]>>>();
  for (const member of shape.members) {
    if (member.type !== "TSPropertySignature" || member.computed || member.kind != null) return undefined;
    const { key, typeAnnotation } = member;
    const name = key.type === "Identifier" ? key.name : key.type === "StringLiteral" ? key.value : undefined;
    if (name === undefined || fields.has(name) || typeAnnotation == null) return undefined;

    const annotation = typeAnnotation.typeAnnotation;
    const types = annotation.type === "TSUnionType" ? annotation.types : [annotation];
    if (types.length > 32) return undefined;
    const accepts: ClientResponseType[] = [];
    for (const type of types) {
      const scalar = readAxiosResponseScalar(type);
      if (!scalar) return undefined;
      accepts.push(scalar);
    }
    // Supported unions are finite literal sets or a single scalar widened by null.
    const nonNull = accepts.filter(({ kind }) => kind !== "null");
    if (nonNull.length > 1 && nonNull.some(({ kind }) => kind !== "literal")) return undefined;
    fields.set(name, { required: member.optional !== true, accepts });
  }
  return fields;
}

function scanProgram(
  program: Program,
  file: string,
  options: IClientConsumptionOptions,
  collectTemplate?: (owner: IAngularClientTemplateOwner) => void,
  mapLocation?: IClientScriptBlock["mapLocation"],
  collected?: ReturnType<typeof callSites>,
  jqueryOverride?: boolean,
): IClientUsage[] {
  const members = new Map(collectMethodCallsFromProgram(program, file).map((call) => [call.range.start, call]));
  const templateScopes: IScope[] | undefined = collectTemplate && program.body.some((node) =>
    node.type === "ImportDeclaration" && node.source.value === "@angular/core")
    ? []
    : undefined;
  const { sites, axiosNames, nativeXhrModified, angularJsBindings, writes } = collected ?? callSites(program, templateScopes);
  if (templateScopes && collectTemplate) collectAngularTemplates(templateScopes, collectTemplate);
  const usages: IClientUsage[] = [];
  const angularClasses = program.body.some((node) =>
    node.type === "ImportDeclaration" && node.source.value === "@angular/common/http")
    ? new Map<IScope, ReadonlySet<string>>()
    : undefined;
  const jqueryUnsafe = jqueryOverride ?? (writes !== undefined && jqueryModified(sites, writes, options.aliases));
  for (const site of sites) {
    const found = xhrCall(site, nativeXhrModified) ?? angularJsCall(site, angularJsBindings) ??
      (writes === undefined ? undefined : jqueryCall(site, options.aliases, jqueryUnsafe)) ??
      recognize(site, members, axiosNames, options.aliases, angularClasses);
    const { start, end, loc } = site.node;
    if (!found || !loc) continue;
    const observed = found.reason ? { reason: found.reason }
      : request(site, found.recognizer, found.member, options.observeJsonRequest !== undefined);
    const url = staticString(observed.url, site.scope);
    const unresolvedReason = observed.reason ?? (url === undefined ? "dynamic-url" : undefined);
    const staticUrl = url === undefined ? undefined : unwrap(observed.url)?.type === "StringLiteral" ? "literal" : "expression";
    const original: ILocation = {
      file, line: loc.start.line, column: loc.start.column, start: start ?? undefined, end: end ?? undefined,
    };
    const location = mapLocation?.(original) ?? original;
    if (!unresolvedReason && observed.jsonBody !== undefined) options.observeJsonRequest?.(location, observed.jsonBody);
    if (!unresolvedReason && found.recognizer === "axios" && found.member === "get" && options.observeJsonResponse) {
      const expectation = readAxiosResponseExpectation(site);
      if (expectation) options.observeJsonResponse(location, expectation);
    }
    usages.push({
      location,
      evidence: { recognizer: found.recognizer, callee: found.callee, staticUrl },
      method: observed.method,
      url,
      confidence: unresolvedReason ? "low" : staticUrl === "literal" ? "high" : "medium",
      unresolvedReason,
    });
  }
  return usages.sort((left, right) => (left.location.start ?? 0) - (right.location.start ?? 0));
}

function readProgram(ast: unknown): Program {
  const parsed = ast as ICachedProgram;
  if (!parsed?.program || parsed.errors?.length) throw new SyntaxError("Client source did not parse cleanly");
  return parsed.program;
}

function importIdentity({ node, source }: IBinding): string | undefined {
  switch (node.type) {
    case "ImportNamespaceSpecifier": return JSON.stringify([source, "namespace"]);
    case "ImportDefaultSpecifier": return JSON.stringify([source, "member", "default"]);
    case "ImportSpecifier": return JSON.stringify([
      source, "member", node.imported.type === "Identifier" ? node.imported.name : node.imported.value,
    ]);
    default: return undefined;
  }
}

function scanVueEvents(
  events: readonly Omit<IVueClientScript, "setup">[],
  setupScope: IScope | undefined,
  file: string,
  options: IClientConsumptionOptions,
): IClientUsage[] {
  if (!setupScope) return [];
  const usages: IClientUsage[] = [];
  for (const event of events) {
    let program: Program;
    try {
      program = readProgram(event.ast);
    } catch {
      continue;
    }
    const [statement] = program.body;
    if (program.body.length !== 1 || statement?.type !== "ExpressionStatement" ||
        statement.expression.type !== "CallExpression") continue;
    const node = statement.expression;
    const { callee } = node;
    if (callee.type !== "MemberExpression" || callee.computed ||
        callee.object.type !== "Identifier" || callee.property.type !== "Identifier") continue;

    const name = callee.object.name;
    const active = bindings(setupScope, name);
    const [binding] = active;
    if (active.length !== 1 || !binding || importIdentity(binding) === undefined) continue;
    // Template code has a separate source coordinate system. Only the
    // verified receiver binding can travel between the two scopes.
    const scope: IScope = { bindings: new Map([[name, [binding]]]), functionBoundary: true };
    const axiosNames = new Set(binding.axios ? [name] : []);
    usages.push(...scanProgram(program, file, options, undefined, event.mapLocation, {
      sites: [{ node, scope }], axiosNames, nativeXhrModified: false,
      angularJsGlobalModified: false, angularJsBindings: new Map(),
    }));
  }
  return usages;
}

/**
 * Share module imports across both Vue script blocks. Setup declarations have
 * their own scope and cannot change binding resolution in the classic script.
 */
export function scanVueClientScripts(
  scripts: readonly IVueClientScript[],
  file: string,
  options: IClientConsumptionOptions,
  template?: {
    readonly events: readonly Omit<IVueClientScript, "setup">[];
    readonly onUnsupported: () => void;
  },
): IClientUsage[] | undefined {
  function combine(scriptUsages: IClientUsage[], setupScope?: IScope): IClientUsage[] {
    if (template && template.events.length > 0) {
      const templateUsages = scanVueEvents(template.events, setupScope, file, options);
      if (templateUsages.length !== template.events.length) template.onUnsupported();
      scriptUsages.push(...templateUsages);
    }
    return scriptUsages.sort((left, right) => (left.location.start ?? 0) - (right.location.start ?? 0));
  }

  const [first, second] = scripts;
  if (!first) return combine([]);
  if (!second) {
    const program = readProgram(first.ast);
    const root: IScope = { bindings: new Map(), functionBoundary: true };
    const sites = callSites(program, undefined, root);
    const setupScope = first.setup ? root : undefined;
    return combine(scanProgram(program, file, options, undefined, first.mapLocation, sites), setupScope);
  }

  if (scripts.length !== 2 || first.setup === second.setup) return undefined;
  const classic = first.setup ? second : first;
  const setup = first.setup ? first : second;
  const classicProgram = readProgram(classic.ast);
  const setupProgram = readProgram(setup.ast);
  if (setupProgram.body.some((node) => node.type === "ExportDefaultDeclaration" ||
    node.type === "ExportAllDeclaration" || (node.type === "ExportNamedDeclaration" && node.exportKind !== "type"))) {
    return undefined;
  }

  const moduleScope: IScope = { bindings: new Map(), functionBoundary: true };
  const moduleAxios = new Set<string>();
  const imports = new Set<Node>();
  for (const program of [classicProgram, setupProgram]) {
    for (const node of program.body) {
      if (node.type !== "ImportDeclaration") continue;
      if (node.attributes?.length || node.assertions?.length || node.phase) return undefined;
      imports.add(node);
      bindImports(node, moduleScope, moduleAxios);
    }
  }
  for (const [name, entries] of moduleScope.bindings) {
    const [firstImport] = entries;
    if (!firstImport) continue;
    const identity = importIdentity(firstImport);
    if (entries.some((entry) => importIdentity(entry) !== identity)) return undefined;
    if (entries.length > 1) moduleScope.bindings.set(name, [firstImport]);
  }

  const classicSites = callSites(classicProgram, undefined, moduleScope, moduleAxios, imports);
  const setupParent: IScope = { bindings: new Map(), functionBoundary: true };
  for (const [name, entries] of moduleScope.bindings) {
    if (entries.length > 1 && entries.some((entry) => importIdentity(entry) !== undefined)) return undefined;
    // Classic declarations still shadow globals in setup, but cross-block
    // initializer offsets are incomparable and cannot prove a static value.
    setupParent.bindings.set(name, entries.map(({ init: _init, ...binding }) => binding));
  }
  const setupRoot: IScope = { parent: setupParent, bindings: new Map(), functionBoundary: true };
  const setupSites = callSites(setupProgram, undefined, setupRoot, new Set(moduleAxios), imports);

  const nativeXhrModified = classicSites.nativeXhrModified || setupSites.nativeXhrModified;
  const angularJsGlobalModified = classicSites.angularJsGlobalModified || setupSites.angularJsGlobalModified;
  const blockEvidence = (sites: ReturnType<typeof callSites>) => ({
    ...sites, nativeXhrModified,
    angularJsBindings: angularJsGlobalModified ? new Map<Node, boolean>() : sites.angularJsBindings,
  });
  return combine([
    ...scanProgram(classicProgram, file, options, undefined, classic.mapLocation, blockEvidence(classicSites)),
    ...scanProgram(setupProgram, file, options, undefined, setup.mapLocation, blockEvidence(setupSites)),
  ], setupRoot);
}

/** Maps script-local offsets to their original positions in a component file. */
export function clientScriptLocation(source: string, file: string, offset: number): IClientScriptBlock["mapLocation"] {
  const base = offsetToPosition(source, offset);
  return ({ line, column, start, end }) => ({
    file,
    line: base.line + line - 1,
    column: line === 1 ? base.column + column : column,
    start: start === undefined ? undefined : offset + start,
    end: end === undefined ? undefined : offset + end,
  });
}

/** Svelte's module bindings are visible in the instance script, with independent source offsets. */
export function scanSvelteClientScripts(
  module: IClientScriptBlock | undefined,
  instance: IClientScriptBlock | undefined,
  file: string,
  options: IClientConsumptionOptions,
): IClientUsage[] {
  if (!module || !instance) {
    const script = module ?? instance;
    return script ? scanProgram(readProgram(script.ast), file, options, undefined, script.mapLocation) : [];
  }
  const moduleScope: IScope = { bindings: new Map(), functionBoundary: true };
  const moduleProgram = readProgram(module.ast);
  const moduleCalls = callSites(moduleProgram, undefined, moduleScope);
  const inherited: IScope = { bindings: new Map(), functionBoundary: true };
  for (const [name, entries] of moduleScope.bindings) {
    // A binding still shadows globals. Initializers have script-local offsets
    // and cannot prove an ordering relative to the other script.
    inherited.bindings.set(name, entries.map(({ init: _init, ...entry }) => entry));
  }
  const instanceScope: IScope = { parent: inherited, bindings: new Map(), functionBoundary: true };
  const instanceProgram = readProgram(instance.ast);
  const inheritedAxios = new Set(
    [...moduleCalls.axiosNames].filter((name) => inherited.bindings.get(name)?.some(({ axios }) => axios)),
  );
  const instanceCalls = callSites(instanceProgram, undefined, instanceScope, inheritedAxios);
  const angularJsModified = moduleCalls.angularJsGlobalModified || instanceCalls.angularJsGlobalModified;
  const nativeXhrModified = moduleCalls.nativeXhrModified || instanceCalls.nativeXhrModified;
  const writes = [...(moduleCalls.writes ?? []), ...(instanceCalls.writes ?? [])];
  const sites = [...moduleCalls.sites, ...instanceCalls.sites];
  const jqueryUnsafe = jqueryModified(sites, writes, options.aliases);
  function scan(script: IClientScriptBlock, program: Program, calls: ReturnType<typeof callSites>) {
    return scanProgram(program, file, options, undefined, script.mapLocation, {
      ...calls, nativeXhrModified,
      angularJsBindings: angularJsModified ? new Map() : calls.angularJsBindings,
    }, jqueryUnsafe);
  }
  return [
    ...scan(module, moduleProgram, moduleCalls),
    ...scan(instance, instanceProgram, instanceCalls),
  ].sort((left, right) => (left.location.start ?? 0) - (right.location.start ?? 0));
}

/** Scans the same parse tree supplied to the TypeScript LanguageIR collector. */
export function scanClientAst(
  ast: unknown,
  file: string,
  options: IClientConsumptionOptions,
  collectTemplate?: (owner: IAngularClientTemplateOwner) => void,
): IClientUsage[] {
  return scanProgram(readProgram(ast), file, options, collectTemplate);
}

/** Fallback for syntax that the current shared AST cache cannot parse, including decorators. */
export function scanClientSource(
  source: string,
  file: string,
  options: IClientConsumptionOptions,
  collectTemplate?: (owner: IAngularClientTemplateOwner) => void,
): IClientUsage[] {
  return scanProgram(parseWithProgram(source, file).program as Program, file, options, collectTemplate);
}
