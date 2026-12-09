
import fs from "node:fs";
import { parseFig, nodeId } from "openfig-core";

const filename = `${process.env.HOME}/Downloads/agency-website.fig`;

console.log("Reading Figma file...");

const buffer = fs.readFileSync(filename);

console.log("File size:", buffer.length);

console.log("Parsing Figma document...");

const doc = parseFig(new Uint8Array(buffer));

console.log("\n===== DOCUMENT INFO =====");

console.log("Header:", doc.header);
console.log("Total nodes:", doc.nodes.length);
console.log("Total images:", doc.images.size);

console.log("\n===== NODE TYPES =====");

const typeCounts = {};

for (const node of doc.nodes) {
    typeCounts[node.type] = (typeCounts[node.type] || 0) + 1;
}

console.log(typeCounts);

/*
console.log("\n===== FIRST 15 NODES =====");

for (const node of doc.nodes.slice(0, 40)) {

    console.log({
        id: nodeId(node),
        type: node.type,
        name: node.name,
        fields: Object.keys(node)
    });
}
*/
console.log("\n===== SEARCHING FOR TARGET FRAME =====");

const searchName = "Landing Page";

const matches = doc.nodes.filter(node =>
    node.name?.toLowerCase().includes(searchName.toLowerCase())
);

console.log("Matches found:", matches.length);

for (const node of matches) {

    console.log("\n------------------------------");

    console.log("ID:", nodeId(node));
    console.log("TYPE:", node.type);
    console.log("NAME:", node.name);

    console.log("ALL FIELDS:", Object.keys(node));

    console.log("FULL NODE:");

    console.dir(node, { depth: 3 });
}

console.log("\n===== POSSIBLE ROOT FRAMES =====");

const frames = doc.nodes.filter(node =>
    node.type === "FRAME" ||
    node.type === "CANVAS" ||
    node.type === "COMPONENT"
);

console.log("Total candidates:", frames.length);

for (const node of frames) {

    console.log({
        id: nodeId(node),
        type: node.type,
        name: node.name,
        fields: Object.keys(node)
    });

}

console.log("\n===== EXACT NAME SEARCH =====");

for (const node of doc.nodes) {

    if (node.name === "Landing Page") {

        console.log("\nFOUND TARGET:");

        console.dir(node, { depth: 5 });

        console.log("\nNODE ID:", nodeId(node));
        console.log("NODE TYPE:", node.type);
    }
}

console.log("\n===== EMBEDDED IMAGES =====");

for (const [name, bytes] of [...doc.images.entries()].slice(0, 5)) {
    console.log(name, bytes.length, "bytes");
}

console.log("\nParsing completed!");

