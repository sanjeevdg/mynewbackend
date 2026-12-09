
import fs from "node:fs";
import path from "node:path";
import {
    parseFig,
    nodeId,
    resolveVectorNodePaths
} from "openfig-core";
import YAML from "yaml";

// --------------------------------------------------
// Command-line configuration
// --------------------------------------------------

function readArgs(argv) {
    const args = {};

    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];

        if (!token.startsWith("--")) {
            throw new Error(`Unexpected argument: ${token}`);
        }

        const key = token.slice(2);
        const value = argv[i + 1];

        if (!value || value.startsWith("--")) {
            throw new Error(`Missing value for --${key}`);
        }

        args[key] = value;
        i++;
    }

    return args;
}

const args = readArgs(process.argv.slice(2));

const INPUT_FILE = args.input;
const OUTPUT_DIR = args.output;
const TARGET_NODE_ID = args["node-id"];
const PAGE_NAME = args["page-name"];
const DEBUG = args.debug === "true";

for (const [option, value] of Object.entries({
    "input": INPUT_FILE,
    "output": OUTPUT_DIR,
    "node-id": TARGET_NODE_ID,
    "page-name": PAGE_NAME
})) {
    if (!value) {
        throw new Error(`Required argument missing: --${option}`);
    }
}

if (!fs.existsSync(INPUT_FILE)) {
    throw new Error(`Input Figma file does not exist: ${INPUT_FILE}`);
}

const ASSET_DIR = path.join(OUTPUT_DIR, "figma_assets");

// --------------------------------------------------
// Parse Figma file
// --------------------------------------------------

console.log("Reading Figma file...");

const doc = parseFig(
    new Uint8Array(fs.readFileSync(INPUT_FILE))
);

console.log("\n===== DOCUMENT STRUCTURE =====");

console.log("Document keys:", Object.keys(doc));

for (const key of Object.keys(doc)) {
    const value = doc[key];

    console.log(
        key,
        "type:", typeof value,
        "constructor:", value?.constructor?.name,
        "length:", value?.length,
        "size:", value?.size
    );
}

const firstVector = doc.nodes.find(
    node => node.type === "VECTOR"
);
const nodes = doc.nodes;

// --------------------------------------------------
// Helpers
// --------------------------------------------------
function cleanText(value) {
    if (typeof value !== "string") return value;

    return value
        .replace(/\u2028/g, "\n")
        .replace(/\u2029/g, "\n")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n");
}

function guidKey(guid) {
    if (!guid) return null;

    if (typeof guid === "string") {
        return guid;
    }

    return `${guid.sessionID}:${guid.localID}`;
}

function getHashHex(hash) {
    if (!hash) return null;

    return Buffer.from(Object.values(hash)).toString("hex");
}

function colorToHex(color) {
    if (!color) return undefined;

    const channel = value =>
        Math.round(Math.max(0, Math.min(1, value)) * 255)
            .toString(16)
            .padStart(2, "0");

    return (
        "#" +
        channel(color.r) +
        channel(color.g) +
        channel(color.b)
    );
}

function getSolidFill(fills = []) {
    return fills.find(
        fill =>
            fill.type === "SOLID" &&
            fill.visible !== false
    );
}

function getImageFill(fills = []) {
    return fills.find(
        fill =>
            fill.type === "IMAGE" &&
            fill.visible !== false
    );
}

function getGradientFill(paints) {
    return (paints || []).find(
        item =>
            item.type?.startsWith("GRADIENT_") &&
            item.visible !== false
    );
}

function gradientToCSS(fill) {
    if (!fill?.stops?.length) return null;

    const stops = fill.stops.map(stop => {
        const color = colorToHex(stop.color);
        const alpha = stop.color?.a ?? 1;
        const position = (stop.position ?? 0) * 100;

        const colorWithAlpha =
            alpha < 1
                ? `rgba(${Math.round(stop.color.r * 255)}, ${Math.round(stop.color.g * 255)}, ${Math.round(stop.color.b * 255)}, ${alpha})`
                : color;

        return `${colorWithAlpha} ${position}%`;
    });

    if (fill.type === "GRADIENT_RADIAL") {
        return `radial-gradient(circle, ${stops.join(", ")})`;
    }

    if (fill.type === "GRADIENT_LINEAR") {
        return `linear-gradient(90deg, ${stops.join(", ")})`;
    }

    return null;
}

function getStyle(node) {
    const style = {};

    const fill = getSolidFill(node.fillPaints);
    const gradient = getGradientFill(node.fillPaints);

    if (fill?.color) {
        const hex = colorToHex(fill.color);

        if (node.type === "TEXT") {
            style.color = hex;
        } else {
            style.backgroundColor = hex;
        }
    }

    // Linear gradient
    if (gradient && node.type !== "TEXT") {
        style.gradient = {
            type: gradient.type,
            css: gradientToCSS(gradient),
            opacity: gradient.opacity ?? 1,
            stops: gradient.stops,
            transform: gradient.transform
        };
    }

    if (node.opacity !== undefined && node.opacity !== 1) {
        style.opacity = node.opacity;
    }

    // Basic text formatting
    if (node.type === "TEXT") {
        if (node.fontName?.family) {
            style.fontFamily = node.fontName.family;
        }

        if (node.fontName?.style) {
            style.fontStyle = node.fontName.style;
        }

        if (node.fontSize !== undefined) {
            style.fontSize = node.fontSize;
        }

        if (node.derivedTextData?.fontMetaData?.[0]?.fontWeight !== undefined) {
            style.fontWeight =
                node.derivedTextData.fontMetaData[0].fontWeight;
        }

        if (node.lineHeight) {
            style.lineHeight = {
                value: node.lineHeight.value,
                units: node.lineHeight.units
            };
        }

        if (node.letterSpacing) {
            style.letterSpacing = {
                value: node.letterSpacing.value,
                units: node.letterSpacing.units
            };
        }

        if (node.textAlignHorizontal) {
            style.textAlign = node.textAlignHorizontal.toLowerCase();
        }

        if (node.textAlignVertical) {
            style.textAlignVertical = node.textAlignVertical;
        }

        if (node.textAutoResize) {
            style.textAutoResize = node.textAutoResize;
        }

        if (
            node.textDecoration &&
            node.textDecoration !== "NONE"
        ) {
            style.textDecoration = node.textDecoration;
        }
    }

    // Basic border information
    const stroke = (node.strokePaints || []).find(
        item =>
            item.type === "SOLID" &&
            item.visible !== false
    );

    if (stroke?.color) {
        style.borderColor = colorToHex(stroke.color);
    }

    if (node.strokeWeight) {
        style.borderWidth = node.strokeWeight;
    }

    if (node.strokeAlign) {
        style.strokeAlign = node.strokeAlign;
    }

    if (node.strokeJoin) {
        style.strokeJoin = node.strokeJoin;
    }

    if (node.strokeCap) {
        style.strokeCap = node.strokeCap;
    }

    if (gradient) {
        console.log(
            "Converted gradient:",
            node.name,
            gradient.type
        );
    }

    return style;
}

// Detect the actual embedded image format
function getImageExtension(bytes) {
    if (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        return "png";
    }

    if (
        bytes[0] === 0xff &&
        bytes[1] === 0xd8
    ) {
        return "jpg";
    }

    if (
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP"
    ) {
        return "webp";
    }

    if (
        bytes.toString("ascii", 0, 4) === "<svg"
    ) {
        return "svg";
    }

    return "bin";
}


// --------------------------------------------------
// Build parent-child lookup
// --------------------------------------------------

const childrenMap = new Map();

for (const node of nodes) {
    const parentKey = guidKey(node.parentIndex?.guid);

    if (!parentKey) continue;

    if (!childrenMap.has(parentKey)) {
        childrenMap.set(parentKey, []);
    }

    childrenMap.get(parentKey).push(node);
}

for (const children of childrenMap.values()) {
    children.sort((a, b) => {
        const posA = a.parentIndex?.position ?? "";
        const posB = b.parentIndex?.position ?? "";

        return posA < posB ? -1 : posA > posB ? 1 : 0;
    });
}

// --------------------------------------------------
// Convert Figma node types
// --------------------------------------------------

function getNodeType(node, imageFill) {
    if (node.type === "BOOLEAN_OPERATION") {
        return "boolean_operation";
    }

    if (imageFill) return "image";

    const mapping = {
        FRAME: "frame",
        GROUP: "group",
        INSTANCE: "instance",
        SYMBOL: "instance",
        TEXT: "text",
        RECTANGLE: "rectangle",
        ROUNDED_RECTANGLE: "rectangle",
        ELLIPSE: "ellipse",
        VECTOR: "vector",
        BOOLEAN_OPERATION: "vector"
    };

    return mapping[node.type] || "group";
}

// --------------------------------------------------
// Resolve component instances
// --------------------------------------------------

function getSymbolForInstance(node) {
    if (!node) {
        return null;
    }

    if (node.type !== "INSTANCE") {
        return null;
    }

    const symbolGuid = node.symbolData?.symbolID;

    if (!symbolGuid) {
        return null;
    }

    const symbolKey = guidKey(symbolGuid);

    return nodes.find(
        candidate =>
            candidate?.type === "SYMBOL" &&
            guidKey(candidate.guid) === symbolKey
    ) || null;
}

// --------------------------------------------------
// Image paths
// --------------------------------------------------

const imagePaths = new Map();

// --------------------------------------------------
// Extract embedded images
// --------------------------------------------------

fs.mkdirSync(ASSET_DIR, { recursive: true });

for (const [hash, imageBytes] of doc.images) {

    const extension = getImageExtension(
        Buffer.from(imageBytes)
    );

    const filename = `${hash}.${extension}`;

    const outputPath = path.join(
        ASSET_DIR,
        filename
    );

    fs.writeFileSync(outputPath, imageBytes);

    // Store a path relative to the generated YAML file.
    imagePaths.set(
        hash,
        `figma_assets/${filename}`
    );
}

console.log("Extracted images:", imagePaths.size);

// --------------------------------------------------
// SVG path bounds
// --------------------------------------------------

function getSVGPathBounds(path) {
    const tokens = path.match(
        /[MLCZ]|[-+]?(?:\d*\.)?\d+(?:[eE][-+]?\d+)?/g
    ) || [];

    let i = 0;
    let command = null;

    let current = { x: 0, y: 0 };
    let start = { x: 0, y: 0 };

    const points = [];

    function addPoint(x, y) {
        points.push({ x, y });
    }

    function readPoint() {
        return {
            x: Number(tokens[i++]),
            y: Number(tokens[i++])
        };
    }

    function cubicAt(p0, p1, p2, p3, t) {
        const mt = 1 - t;

        return (
            mt * mt * mt * p0 +
            3 * mt * mt * t * p1 +
            3 * mt * t * t * p2 +
            t * t * t * p3
        );
    }

    function cubicExtrema(p0, p1, p2, p3) {
        const a = -p0 + 3 * p1 - 3 * p2 + p3;
        const b = 2 * (p0 - 2 * p1 + p2);
        const c = p1 - p0;

        if (Math.abs(a) < 1e-10) {
            if (Math.abs(b) < 1e-10) return [];

            const t = -c / b;
            return t > 0 && t < 1 ? [t] : [];
        }

        const discriminant = b * b - 4 * a * c;

        if (discriminant < 0) return [];

        const root = Math.sqrt(discriminant);

        return [
            (-b + root) / (2 * a),
            (-b - root) / (2 * a)
        ].filter(t => t > 0 && t < 1);
    }

    while (i < tokens.length) {
        if (/^[MLCZ]$/.test(tokens[i])) {
            command = tokens[i++];
        }

        if (command === "M") {
            current = readPoint();
            start = { ...current };
            addPoint(current.x, current.y);
            command = "L";

        } else if (command === "L") {
            current = readPoint();
            addPoint(current.x, current.y);

        } else if (command === "C") {
            const p0 = current;
            const p1 = readPoint();
            const p2 = readPoint();
            const p3 = readPoint();

            addPoint(p0.x, p0.y);
            addPoint(p3.x, p3.y);

            const tx = cubicExtrema(
                p0.x, p1.x, p2.x, p3.x
            );

            const ty = cubicExtrema(
                p0.y, p1.y, p2.y, p3.y
            );

            for (const t of [...tx, ...ty]) {
                addPoint(
                    cubicAt(p0.x, p1.x, p2.x, p3.x, t),
                    cubicAt(p0.y, p1.y, p2.y, p3.y, t)
                );
            }

            current = p3;

        } else if (command === "Z") {
            addPoint(start.x, start.y);
            current = { ...start };

        } else {
            throw new Error(
                `Unsupported SVG path command: ${command}`
            );
        }
    }

    if (!points.length) return null;

    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);

    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);

    return {
        minX,
        minY,
        maxX,
        maxY,
        width: maxX - minX,
        height: maxY - minY
    };
}


function convertFillPaints(node) {
    return (node.fillPaints || [])
        .filter(paint => paint.visible !== false)
        .map(paint => {
            const result = {
                type: paint.type,
                opacity: paint.opacity ?? 1,
                blendMode: paint.blendMode || "NORMAL"
            };

            if (paint.type === "SOLID") {
                result.color = paint.color
                    ? colorToHex(paint.color)
                    : null;
            }

            if (paint.type?.startsWith("GRADIENT_")) {
                result.css = gradientToCSS(paint);
                result.stops = paint.stops || [];
                result.transform = paint.transform || null;
            }

            if (paint.type === "IMAGE") {
                const imageRef = getHashHex(paint.image?.hash);

                result.imageRef = imageRef;
                result.image = imagePaths.get(imageRef) || null;
                result.imageScaleMode = paint.imageScaleMode || "FILL";
                result.transform = paint.transform || null;
                result.rotation = paint.rotation ?? 0;
                result.scale = paint.scale ?? 1;

                result.originalImageSize = {
                    width: paint.originalImageWidth ?? null,
                    height: paint.originalImageHeight ?? null
                };

                result.imageShouldColorManage =
                    paint.imageShouldColorManage ?? false;
            }

            return result;
        });
}

// --------------------------------------------------
// Convert vector geometry
// --------------------------------------------------

function convertVector(node) {

    const resolved = resolveVectorNodePaths(doc, node);

    function convertPaths(paths) {

        return paths.map(path => ({
            path: path.svgPath,

            bounds: getSVGPathBounds(path.svgPath),

            windingRule: path.windingRule,
            styleID: path.styleID,

            paints: (path.paints || [])
                .filter(paint => paint.visible !== false)
                .map(paint => {

                    if (paint.type === "SOLID") {
                        return {
                            type: "SOLID",
                            color: paint.color,
                            opacity: paint.opacity ?? 1
                        };
                    }

                    if (paint.type?.startsWith("GRADIENT_")) {
                        return {
                            type: paint.type,
                            css: gradientToCSS(paint),
                            opacity: paint.opacity ?? 1,
                            stops: paint.stops || [],
                            transform: paint.transform || null
                        };
                    }

                    return {
                        type: paint.type,
                        opacity: paint.opacity ?? 1
                    };
                })
        }));
    }

    return {
        normalizedSize: {
            x: node.vectorData?.normalizedSize?.x ?? node.size?.x,
            y: node.vectorData?.normalizedSize?.y ?? node.size?.y
        },
        fill: convertPaths(resolved.fill),
        stroke: convertPaths(resolved.stroke),
        strokeWeight: node.strokeWeight ?? 1,
        strokeAlign: node.strokeAlign || "CENTER",
        strokeCap: node.strokeCap || null,
        strokeJoin: node.strokeJoin || null
    };
}

// --------------------------------------------------
// Convert individual Figma node
// --------------------------------------------------

function convertNode(node, depth = 0) {

    if (depth > 30) {
        return null;
    }

    if (!node) return null;

    if (DEBUG) {
        console.log(
            "Converting node:",
            nodeId(node),
            node.type,
            node.name
        );
    }

    const imageFill = getImageFill(node?.fillPaints);

    const transform = node?.transform || {};
    const size = node?.size || {};

    const result = {
        id: nodeId(node).replace(":", "_"),
        type: getNodeType(node, imageFill),
        name: node.name || "",
        x: Number(transform.m02 || 0),
        y: Number(transform.m12 || 0),
        width: Number(size.x || 0),
        height: Number(size.y || 0),
        style: getStyle(node),

        ...(node.cornerRadius !== undefined
            ? { cornerRadius: node.cornerRadius }
            : {})
    };

    // Fills
    const fills = convertFillPaints(node);

    if (fills.length) {
        result.fills = fills;
    }

    // Effects
    if (node.effects?.length) {

        result.effects = node.effects.map(effect => ({
            type: effect.type,
            visible: effect.visible,
            blendMode: effect.blendMode,

            ...(effect.offset
                ? {
                    offset: {
                        x: effect.offset.x,
                        y: effect.offset.y
                    }
                }
                : {}),

            ...(effect.radius !== undefined
                ? { radius: effect.radius }
                : {}),

            ...(effect.spread !== undefined
                ? { spread: effect.spread }
                : {}),

            ...(effect.color
                ? {
                    color: {
                        r: effect.color.r,
                        g: effect.color.g,
                        b: effect.color.b,
                        a: effect.color.a
                    }
                }
                : {}),

            ...(effect.showShadowBehindNode !== undefined
                ? { showShadowBehindNode: effect.showShadowBehindNode }
                : {})
        }));
    }

    // Auto layout
    if (node.stackMode && node.stackMode !== "NONE") {

        result.autoLayout = {
            direction: node.stackMode.toLowerCase(),

            ...(node.stackSpacing !== undefined
                ? { spacing: node.stackSpacing }
                : {}),

            ...(node.stackPrimaryAlignItems
                ? { primaryAlign: node.stackPrimaryAlignItems }
                : {}),

            ...(node.stackCounterAlignItems
                ? { counterAlign: node.stackCounterAlignItems }
                : {}),

            ...(node.stackHorizontalPadding !== undefined
                ? { horizontalPadding: node.stackHorizontalPadding }
                : {}),

            ...(node.stackVerticalPadding !== undefined
                ? { verticalPadding: node.stackVerticalPadding }
                : {}),

            ...(node.stackCounterSizing
                ? { counterSizing: node.stackCounterSizing }
                : {})
        };
    }

    // Vector geometry
    if (
        node.type === "VECTOR" ||
        node.type === "BOOLEAN_OPERATION"
    ) {
        result.vector = convertVector(node);
    }

    // Text content
    if (node.type === "TEXT") {
        result.text = (
            node.textData?.characters || ""
        )
            .replace(/\r\n/g, "\n")
            .replace(/\r/g, "\n")
            .replace(/\u2028/g, "\n")
            .replace(/\u2029/g, "\n");
    }

    // Image content
    if (imageFill) {

        const imageRef = getHashHex(imageFill.image?.hash);

        result.imageRef = imageRef;
        result.image = imagePaths.get(imageRef) || null;

        result.imageScaleMode =
            imageFill.imageScaleMode || "FILL";

        result.style.objectFit =
            imageFill.imageScaleMode === "STRETCH"
                ? "fill"
                : "cover";

        // Preserve original image metadata
        result.imageTransform = imageFill.transform || null;
        result.imageRotation = imageFill.rotation ?? 0;
        result.imageScale = imageFill.scale ?? 1;

        result.originalImageSize = {
            width: imageFill.originalImageWidth ?? null,
            height: imageFill.originalImageHeight ?? null
        };

        result.imageBlendMode = imageFill.blendMode || "NORMAL";

        if (imageFill.altText) {
            result.altText = imageFill.altText;
        }

        result.imageShouldColorManage =
            imageFill.imageShouldColorManage ?? false;
    }

    // Preserve clipping information
    if (node.clipsContent !== undefined) {
        result.clipsContent = node.clipsContent;
    }

    // Preserve rotation/transform when non-identity
    if (
        transform.m01 ||
        transform.m10 ||
        transform.m00 !== 1 ||
        transform.m11 !== 1
    ) {
        if (node.transform) {
            result.transform = {
                m00: node.transform.m00,
                m01: node.transform.m01,
                m02: node.transform.m02,
                m10: node.transform.m10,
                m11: node.transform.m11,
                m12: node.transform.m12
            };
        }
    }

    // --------------------------------------------------
    // Recursively convert children
    // --------------------------------------------------

    let children = [];

    if (node.type !== "BOOLEAN_OPERATION") {
        children =
            childrenMap.get(guidKey(node.guid)) || [];
    }

    // Resolve Figma component instances to their symbols.
    if (node.type === "INSTANCE") {

        const symbol = getSymbolForInstance(node);

        if (symbol) {
            children =
                childrenMap.get(guidKey(symbol.guid)) || [];
        }
    }

    if (children.length > 0) {

        result.children = children
            .map(child => convertNode(child, depth + 1))
            .filter(Boolean);
    }

    return result;
}


// --------------------------------------------------
// Find selected root node
// --------------------------------------------------

let home = nodes.find(
    node => nodeId(node) === TARGET_NODE_ID
);

if (!home) {
    throw new Error(
        `Selected node ${TARGET_NODE_ID} was not found in the Figma file`
    );
}

console.log("\nSelected Figma node:");
console.log("ID:", nodeId(home));
console.log("Name:", home.name);
console.log("Type:", home.type);

// --------------------------------------------------
// Resolve root INSTANCE to its SYMBOL
// --------------------------------------------------

let rootContent = home;

if (home.type === "INSTANCE") {

    console.log("\nSelected node is an INSTANCE.");
    console.log("Resolving its SYMBOL...");

    const symbol = getSymbolForInstance(home);

    if (symbol) {
        rootContent = symbol;

        console.log(
            "Resolved SYMBOL:",
            nodeId(symbol),
            symbol.name
        );
    } else {
        console.warn(
            "WARNING: Could not resolve SYMBOL. Using INSTANCE directly."
        );
    }
}

if (
    home.type !== "FRAME" &&
    home.type !== "INSTANCE" &&
    home.type !== "SYMBOL"
) {
    throw new Error(
        `Unsupported root node type: ${home.type}. Select a FRAME, INSTANCE, or SYMBOL.`
    );
}

// --------------------------------------------------
// Get root children
// --------------------------------------------------

const homeChildren =
    childrenMap.get(guidKey(rootContent.guid)) || [];

console.log("\nRoot children:", homeChildren.length);

// --------------------------------------------------
// Build YAML page configuration
// --------------------------------------------------

const pageWidth =
    home.size?.x ?? rootContent.size?.x ?? 0;

const pageHeight =
    home.size?.y ?? rootContent.size?.y ?? 0;

const pageConfig = {
    pages: {
        [PAGE_NAME]: {
            type: "figma_page",

            figma: {
                id: nodeId(home),
                name: home.name || rootContent.name || PAGE_NAME,
                width: pageWidth,
                height: pageHeight,

                sourceType: home.type,

                children: homeChildren
                    .map(child => convertNode(child, 1))
                    .filter(Boolean)
            }
        }
    }
};

// --------------------------------------------------
// Ensure output directories exist
// --------------------------------------------------

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(ASSET_DIR, { recursive: true });

// --------------------------------------------------
// Write YAML
// --------------------------------------------------

const yamlFile = path.join(
    OUTPUT_DIR,
    `${PAGE_NAME}.yaml`
);

const yamlContent = YAML.stringify(pageConfig, {
    indent: 2
});

fs.writeFileSync(
    yamlFile,
    yamlContent,
    "utf8"
);

// --------------------------------------------------
// Write conversion result metadata
// --------------------------------------------------

const result = {
    success: true,

    inputFile: INPUT_FILE,

    selectedNode: {
        id: nodeId(home),
        name: home.name,
        type: home.type
    },

    resolvedNode: {
        id: nodeId(rootContent),
        name: rootContent.name,
        type: rootContent.type
    },

    pageName: PAGE_NAME,

    dimensions: {
        width: pageWidth,
        height: pageHeight
    },

    directChildren: homeChildren.length,

    extractedImages: imagePaths.size,

    yamlFile,

    assetsDir: ASSET_DIR
};

const resultFile = path.join(
    OUTPUT_DIR,
    "conversion-result.json"
);

fs.writeFileSync(
    resultFile,
    JSON.stringify(result, null, 2),
    "utf8"
);


// --------------------------------------------------
// Final summary
// --------------------------------------------------

console.log("\n======================================");
console.log("FIGMA CONVERSION COMPLETED");
console.log("======================================");

console.log("Selected node:", nodeId(home));
console.log("Name:", home.name);
console.log("Type:", home.type);

console.log("Page name:", PAGE_NAME);

console.log(
    "Dimensions:",
    `${pageWidth} x ${pageHeight}`
);

console.log("Direct children:", homeChildren.length);
console.log("Extracted images:", imagePaths.size);

console.log("\nYAML:", yamlFile);
console.log("Assets:", ASSET_DIR);
console.log("Result:", resultFile);

console.log("\n======================================");
