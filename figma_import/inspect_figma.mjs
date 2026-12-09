
import fs from "node:fs";
import { parseFig, nodeId } from "openfig-core";

// --------------------------------------------------
// Read command-line arguments
// --------------------------------------------------

const args = process.argv.slice(2);

function getArg(name) {
    const index = args.indexOf(name);

    if (index === -1 || !args[index + 1]) {
        return null;
    }

    return args[index + 1];
}

const filename = getArg("--input");
const searchName = getArg("--search");

if (!filename) {
    console.error("Missing required argument: --input");
    process.exit(1);
}

if (!searchName) {
    console.error("Missing required argument: --search");
    process.exit(1);
}

if (!fs.existsSync(filename)) {
    console.error("Figma file not found:", filename);
    process.exit(1);
}

// --------------------------------------------------
// Parse Figma document
// --------------------------------------------------

try {

    const buffer = fs.readFileSync(filename);

    console.error("Reading Figma file...");
    console.error("File size:", buffer.length);

    const doc = parseFig(new Uint8Array(buffer));

    console.error("Parsing completed.");
    console.error("Total nodes:", doc.nodes.length);

    // --------------------------------------------------
    // Count node types
    // --------------------------------------------------

    const typeCounts = {};

    for (const node of doc.nodes) {
        typeCounts[node.type] =
            (typeCounts[node.type] || 0) + 1;
    }

    // --------------------------------------------------
    // Identify possible root nodes
    // --------------------------------------------------

    const candidateTypes = new Set([
        "FRAME",
        "CANVAS",
        "COMPONENT",
        "INSTANCE",
        "SYMBOL"
    ]);

    const candidates = doc.nodes
        .filter(node => candidateTypes.has(node.type))
        .map(node => ({
            id: nodeId(node),
            type: node.type,
            name: node.name || "(unnamed)",

            width: node.size?.x ?? 0,
            height: node.size?.y ?? 0
        }));

    // --------------------------------------------------
    // Search for named nodes
    // --------------------------------------------------

    const matches = doc.nodes
        .filter(node =>
            node.name?.toLowerCase().includes(searchName.toLowerCase())
        )
        .map(node => ({
            id: nodeId(node),
            type: node.type,
            name: node.name || "(unnamed)",

            width: node.size?.x ?? 0,
            height: node.size?.y ?? 0
        }));

    // --------------------------------------------------
    // Return JSON
    // --------------------------------------------------

    const result = {
        success: true,

        searchName,

        document: {
            totalNodes: doc.nodes.length,
            totalImages: doc.images.size
        },

        typeCounts,

        candidateCount: candidates.length,

        candidates,

        matches
    };

    // IMPORTANT:
    // Only JSON goes to stdout.
    // Diagnostic messages go to stderr.

    process.stdout.write(
        JSON.stringify(result)
    );

} catch (error) {

    console.error("Figma inspection error:", error);

    process.exit(1);
}

