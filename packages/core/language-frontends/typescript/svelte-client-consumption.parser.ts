import { parse, type AST } from "svelte/compiler";
import type {
  IClientConsumptionOptions,
  IClientConsumptionResult,
  IClientScriptBlock,
} from "../../../contracts/interfaces/core/client-consumption.interface.js";
import { parseAst } from "../../index/ast-cache.service.js";
import { clientScriptLocation, scanSvelteClientScripts } from "./client-consumption.helper.js";

function scriptLanguage(script: AST.Script): "js" | "ts" | undefined {
  if (script.attributes.some(({ name }) => !["lang", "module", "context"].includes(name))) return undefined;
  const lang = script.attributes.find(({ name }) => name === "lang");
  if (!lang) return "js";
  const value = Array.isArray(lang.value) && lang.value.length === 1 ? lang.value[0] : undefined;
  return value?.type === "Text" && (value.data === "js" || value.data === "ts") ? value.data : undefined;
}

function bindScript(source: string, file: string, script: AST.Script, lang: "js" | "ts"): IClientScriptBlock {
  const { content } = script;
  if (!("start" in content) || typeof content.start !== "number" ||
      !("end" in content) || typeof content.end !== "number" ||
      content.start < script.start || content.end > script.end || content.end < content.start) {
    throw new SyntaxError("Missing Svelte script range");
  }
  const { start, end } = content;
  const ast = parseAst({
    source: source.slice(start, end),
    relPath: `${file}.${lang}`,
    language: lang === "ts" ? "typescript" : "javascript",
  });
  if (!ast) throw new SyntaxError("Invalid Svelte script content");
  return { ast, mapLocation: clientScriptLocation(source, file, start) };
}

function needsTemplateScope(fragment: AST.Fragment): boolean {
  return fragment.nodes.some((node) => {
    if (node.type === "Text" || node.type === "Comment") return false;
    if (node.type !== "RegularElement") return true;
    return node.attributes.some((attr) => attr.type !== "Attribute" ||
      (attr.name.startsWith("on") && attr.name.length > 2) ||
      (attr.value !== true && (!Array.isArray(attr.value) || attr.value.some(({ type }) => type !== "Text")))) ||
      needsTemplateScope(node.fragment);
  });
}

/** Scans Svelte script blocks with their original locations. Markup calls retain an unsupported-scope diagnostic. */
export function scanSvelteClientSource(
  source: string,
  file: string,
  options: IClientConsumptionOptions,
): Pick<IClientConsumptionResult, "usages" | "diagnostics"> {
  const diagnostics: Array<IClientConsumptionResult["diagnostics"][number]> = [];
  try {
    const { module, instance, fragment } = parse(source, { modern: true });
    if (needsTemplateScope(fragment)) diagnostics.push({ file, reason: "unsupported-template" });
    const moduleLang = module && scriptLanguage(module);
    const instanceLang = instance && scriptLanguage(instance);
    if ((module && !moduleLang) || (instance && !instanceLang)) {
      diagnostics.push({ file, reason: "unsupported-script" });
      return { usages: [], diagnostics };
    }
    return {
      usages: scanSvelteClientScripts(
        module && moduleLang ? bindScript(source, file, module, moduleLang) : undefined,
        instance && instanceLang ? bindScript(source, file, instance, instanceLang) : undefined,
        file,
        options,
      ),
      diagnostics,
    };
  } catch {
    diagnostics.push({ file, reason: "parse-failed" });
    return { usages: [], diagnostics };
  }
}
