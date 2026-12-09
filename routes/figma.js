
const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { ZipArchive } = require("archiver");

const router = express.Router();
const execFileAsync = promisify(execFile);

// --------------------------------------------------
// Figma directories
// --------------------------------------------------

const FIGMA_DIR = path.join(__dirname, "../figma_import");

const UPLOAD_DIR = path.join(FIGMA_DIR, "uploads");
const OUTPUT_DIR = path.join(FIGMA_DIR, "output");

const INSPECT_SCRIPT = path.join(
    FIGMA_DIR,
    "inspect_figma.mjs"
);

const CONVERT_SCRIPT = path.join(
    FIGMA_DIR,
    "convert_figma_v3.mjs"
);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

// --------------------------------------------------
// Upload configuration
// --------------------------------------------------

const storage = multer.diskStorage({

    destination: function (req, file, cb) {
        cb(null, UPLOAD_DIR);
    },

    filename: function (req, file, cb) {

        const filename =
            `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

        cb(null, filename);
    }
});

const upload = multer({

    storage,

    limits: {
        fileSize: 100 * 1024 * 1024
    },

    fileFilter: function (req, file, cb) {

        if (!file.originalname.toLowerCase().endsWith(".fig")) {
            return cb(new Error("Only .fig files are allowed"));
        }

        cb(null, true);
    }
});

// --------------------------------------------------
// POST /figma/inspect
// --------------------------------------------------

router.post("/inspect", upload.single("file"), async (req, res) => {

    try {

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please upload a .fig file"
            });
        }

        const inputFile = req.file.path;
        const searchName = req.body.searchName;

        if (!searchName || !searchName.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please provide the design page/layer name"
            });
        }

        console.log("Inspecting Figma file:", inputFile);

        const { stdout, stderr } = await execFileAsync(
            "node",
            [
                INSPECT_SCRIPT,
                "--input",
                inputFile,
                "--search",
                searchName.trim()
            ],
            {
                cwd: path.join(__dirname, ".."),
                maxBuffer: 20 * 1024 * 1024,
                timeout: 300000
            }
        );

        if (stderr) {
            console.log("Figma inspection messages:", stderr);
        }

        let inspection;

        try {
            inspection = JSON.parse(stdout);
        } catch (error) {

            console.error("Inspection output:", stdout);

            throw new Error(
                "Inspection script did not return valid JSON"
            );
        }

        return res.json({
            success: true,
            upload_id: path.basename(inputFile),
            filename: req.file.originalname,
            searchName: searchName.trim(),
            inspection
        });

    } catch (error) {

        console.error("Figma inspection failed:", error);

        return res.status(500).json({
            success: false,
            message: error.message,
            details: error.stderr || ""
        });
    }
});

// --------------------------------------------------
// POST /figma/convert
// --------------------------------------------------

router.post("/convert", async (req, res) => {

    let zipFile = null;
    let conversionDir = null;

    try {

        const { upload_id, node_id, page_name } = req.body;

        // Validate inputs

        if (!upload_id || !node_id || !page_name) {
            return res.status(400).json({
                success: false,
                message: "upload_id, node_id and page_name are required"
            });
        }

        // Prevent directory traversal through upload_id

        const safeUploadId = path.basename(upload_id);

        if (safeUploadId !== upload_id) {
            return res.status(400).json({
                success: false,
                message: "Invalid upload_id"
            });
        }

        // Keep page name suitable for filenames

        const safePageName = page_name
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "_");

        if (!safePageName) {
            return res.status(400).json({
                success: false,
                message: "Invalid page_name"
            });
        }

        const inputFile = path.join(
            UPLOAD_DIR,
            safeUploadId
        );

        if (!fs.existsSync(inputFile)) {
            return res.status(404).json({
                success: false,
                message: "Uploaded Figma file not found. Please upload it again."
            });
        }

        // Create a separate output directory for this conversion

        const conversionId = `${safePageName}-${Date.now()}`;

        conversionDir = path.join(
            OUTPUT_DIR,
            conversionId
        );

        fs.mkdirSync(conversionDir, { recursive: true });

        console.log("Converting Figma file:", inputFile);
        console.log("Selected node:", node_id);
        console.log("Page name:", safePageName);

        // Run the converter

        const { stdout, stderr } = await execFileAsync(
            "node",
            [
                CONVERT_SCRIPT,
                "--input",
                inputFile,
                "--output",
                conversionDir,
                "--node-id",
                node_id,
                "--page-name",
                safePageName
            ],
            {
                cwd: path.join(__dirname, ".."),
                maxBuffer: 50 * 1024 * 1024,
                timeout: 600000
            }
        );

        if (stdout) {
            console.log("Conversion output:", stdout);
        }

        if (stderr) {
            console.log("Conversion messages:", stderr);
        }

        // Confirm that the YAML was generated

        const yamlFile = path.join(
            conversionDir,
            `${safePageName}.yaml`
        );

        if (!fs.existsSync(yamlFile)) {
            throw new Error(
                "Conversion completed but YAML file was not found"
            );
        }

        // --------------------------------------------------
        // Package YAML and assets into ZIP
        // --------------------------------------------------

        zipFile = path.join(
            OUTPUT_DIR,
            `${conversionId}.zip`
        );

        await new Promise((resolve, reject) => {

            const output = fs.createWriteStream(zipFile);

            const archive = new ZipArchive({
                zlib: { level: 9 }
            });

            output.on("close", resolve);

            output.on("error", reject);

            archive.on("error", reject);

            archive.pipe(output);

            archive.directory(conversionDir, false);

            archive.finalize().catch(reject);
        });

        console.log("Figma ZIP created:", zipFile);

        // Send ZIP to caller

        res.download(
            zipFile,
            `${safePageName}.zip`,
            (error) => {

                // Remove temporary files after download

                if (zipFile && fs.existsSync(zipFile)) {
                    fs.unlinkSync(zipFile);
                }

                if (conversionDir && fs.existsSync(conversionDir)) {
                    fs.rmSync(conversionDir, {
                        recursive: true,
                        force: true
                    });
                }

                if (error) {
                    console.error("ZIP download failed:", error);
                }
            }
        );

    } catch (error) {

        console.error("Figma conversion failed:", error);

        if (zipFile && fs.existsSync(zipFile)) {
            fs.unlinkSync(zipFile);
        }

        if (conversionDir && fs.existsSync(conversionDir)) {
            fs.rmSync(conversionDir, {
                recursive: true,
                force: true
            });
        }

        if (!res.headersSent) {
            return res.status(500).json({
                success: false,
                message: error.message,
                details: error.stderr || ""
            });
        }
    }
});

module.exports = router;

