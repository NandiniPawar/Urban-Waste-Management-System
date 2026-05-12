const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const SUBMISSIONS_FILE = path.join(DATA_DIR, "submissions.json");

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function ensureStorage() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(SUBMISSIONS_FILE)) {
    fs.writeFileSync(SUBMISSIONS_FILE, "[]\n", "utf8");
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function safeJoin(base, target) {
  const resolved = path.resolve(base, target);
  if (!resolved.startsWith(path.resolve(base))) return null;
  return resolved;
}

function serveStatic(req, res) {
  const requestPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const filePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
  const resolved = safeJoin(PUBLIC_DIR, filePath);

  if (!resolved) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    res.end(content);
  });
}

function collectBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 15 * 1024 * 1024) {
        reject(new Error("Upload too large. Please keep image size under 15 MB."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function parseMultipart(buffer, boundary) {
  const boundaryText = `--${boundary}`;
  const sections = buffer.toString("binary").split(boundaryText).slice(1, -1);
  const fields = {};
  const files = {};

  for (const section of sections) {
    const trimmed = section.replace(/^\r\n/, "").replace(/\r\n$/, "");
    const separator = trimmed.indexOf("\r\n\r\n");
    if (separator === -1) continue;

    const rawHeaders = trimmed.slice(0, separator);
    const rawBody = trimmed.slice(separator + 4);
    const disposition = rawHeaders.match(/Content-Disposition: form-data; name="([^"]+)"(?:; filename="([^"]*)")?/i);
    if (!disposition) continue;

    const name = disposition[1];
    const filename = disposition[2];
    const contentType = (rawHeaders.match(/Content-Type: ([^\r\n]+)/i) || [])[1] || "application/octet-stream";
    const bodyBuffer = Buffer.from(rawBody, "binary");

    if (filename) {
      files[name] = {
        filename: path.basename(filename),
        contentType,
        data: bodyBuffer
      };
    } else {
      fields[name] = Buffer.from(rawBody, "binary").toString("utf8");
    }
  }

  return { fields, files };
}

function readSubmissions() {
  try {
    return JSON.parse(fs.readFileSync(SUBMISSIONS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function writeSubmissions(submissions) {
  fs.writeFileSync(SUBMISSIONS_FILE, `${JSON.stringify(submissions, null, 2)}\n`, "utf8");
}

function publicSubmission(record) {
  return {
    id: record.id,
    submittedAt: record.submittedAt,
    name: record.name,
    address: record.address,
    email: record.email,
    phone: record.phone,
    landmark: record.landmark,
    wasteType: record.wasteType,
    notes: record.notes,
    estimatedWeightKg: record.estimatedWeightKg,
    urgency: record.urgency,
    imageName: record.imageOriginalName,
    imageUrl: record.imageStoredName ? `/uploads/${record.imageStoredName}` : ""
  };
}

async function handleSubmit(req, res) {
  const contentType = req.headers["content-type"] || "";
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);

  if (!boundaryMatch) {
    sendJson(res, 400, { error: "Invalid form upload." });
    return;
  }

  try {
    const body = await collectBody(req);
    const { fields, files } = parseMultipart(body, boundaryMatch[1] || boundaryMatch[2]);
    const required = ["name", "address", "email", "phone", "estimatedWeightKg"];
    const missing = required.filter((field) => !String(fields[field] || "").trim());

    if (missing.length) {
      sendJson(res, 400, { error: `Missing required fields: ${missing.join(", ")}` });
      return;
    }

    const image = files.wasteImage;
    let imageStoredName = "";
    let imageOriginalName = "";

    if (image && image.data.length > 0) {
      const ext = path.extname(image.filename).toLowerCase() || ".jpg";
      imageStoredName = `${Date.now()}-${crypto.randomBytes(5).toString("hex")}${ext}`;
      imageOriginalName = image.filename;
      fs.writeFileSync(path.join(UPLOAD_DIR, imageStoredName), image.data);
    }

    const record = {
      id: crypto.randomUUID(),
      submittedAt: new Date().toISOString(),
      name: fields.name.trim(),
      address: fields.address.trim(),
      email: fields.email.trim(),
      phone: fields.phone.trim(),
      landmark: (fields.landmark || "").trim(),
      wasteType: (fields.wasteType || "Mixed waste").trim(),
      notes: (fields.notes || "").trim(),
      estimatedWeightKg: Number(fields.estimatedWeightKg),
      urgency: (fields.urgency || "Normal").trim(),
      imageOriginalName,
      imageStoredName
    };

    const submissions = readSubmissions();
    submissions.unshift(record);
    writeSubmissions(submissions);

    sendJson(res, 201, { message: "Report submitted successfully.", submission: publicSubmission(record) });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Could not save submission." });
  }
}

function handleList(req, res) {
  const submissions = readSubmissions().map(publicSubmission);
  sendJson(res, 200, { submissions });
}

function serveUpload(req, res) {
  const requestPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const relative = requestPath.replace(/^\/uploads\//, "");
  const resolved = safeJoin(UPLOAD_DIR, relative);

  if (!resolved) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    res.end(content);
  });
}

ensureStorage();

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/submit") {
    handleSubmit(req, res);
    return;
  }

  if (req.method === "GET" && req.url === "/api/submissions") {
    handleList(req, res);
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/uploads/")) {
    serveUpload(req, res);
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed." });
});

server.listen(PORT, () => {
  console.log(`Urban Waste Management System running at http://localhost:${PORT}`);
  console.log(`Saved submissions: ${SUBMISSIONS_FILE}`);
});
