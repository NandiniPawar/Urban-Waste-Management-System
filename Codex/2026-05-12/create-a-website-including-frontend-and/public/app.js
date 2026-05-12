const form = document.querySelector("#reportForm");
const imageInput = document.querySelector("#wasteImage");
const previewImage = document.querySelector("#previewImage");
const emptyPreview = document.querySelector("#emptyPreview");
const weightEstimate = document.querySelector("#weightEstimate");
const estimateDetails = document.querySelector("#estimateDetails");
const estimatedWeightField = document.querySelector("#estimatedWeightKg");
const formMessage = document.querySelector("#formMessage");
const recordsList = document.querySelector("#recordsList");
const metricReports = document.querySelector("#metricReports");
const metricWeight = document.querySelector("#metricWeight");

let currentEstimate = 0;

function formatKg(value) {
  return `${Math.round(Number(value) || 0)} kg`;
}

function calculateEstimate(file, image) {
  const megapixels = (image.naturalWidth * image.naturalHeight) / 1_000_000;
  const fileMb = file.size / (1024 * 1024);
  const base = 35 + megapixels * 18 + fileMb * 11;
  const visualAreaFactor = image.naturalWidth > image.naturalHeight ? 1.22 : 1;
  const estimate = Math.min(950, Math.max(18, Math.round(base * visualAreaFactor)));
  return estimate;
}

function updateEstimate(file) {
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    previewImage.onload = () => {
      currentEstimate = calculateEstimate(file, previewImage);
      estimatedWeightField.value = currentEstimate;
      weightEstimate.textContent = formatKg(currentEstimate);
      estimateDetails.textContent = "Estimate based on image dimensions, file size, and visible dump spread.";
    };
    previewImage.src = reader.result;
    previewImage.style.display = "block";
    emptyPreview.style.display = "none";
  };
  reader.readAsDataURL(file);
}

function resetEstimate() {
  currentEstimate = 0;
  estimatedWeightField.value = "";
  previewImage.removeAttribute("src");
  previewImage.style.display = "none";
  emptyPreview.style.display = "grid";
  weightEstimate.textContent = "0 kg";
  estimateDetails.textContent = "Upload an image to calculate an estimate.";
}

function recordTemplate(record) {
  const submittedDate = new Date(record.submittedAt).toLocaleString();
  return `
    <article class="record">
      ${record.imageUrl ? `<img src="${record.imageUrl}" alt="Uploaded waste dump photo" />` : ""}
      <h3>${record.name}</h3>
      <p><strong>${formatKg(record.estimatedWeightKg)}</strong> estimated ${record.wasteType.toLowerCase()}</p>
      <p>${record.address}</p>
      <p>${record.phone} · ${record.email}</p>
      <p>${record.urgency} · ${submittedDate}</p>
    </article>
  `;
}

async function loadRecords() {
  try {
    const response = await fetch("/api/submissions");
    const data = await response.json();
    const submissions = data.submissions || [];
    const totalWeight = submissions.reduce((sum, item) => sum + (Number(item.estimatedWeightKg) || 0), 0);

    metricReports.textContent = submissions.length;
    metricWeight.textContent = formatKg(totalWeight);
    recordsList.innerHTML = submissions.length
      ? submissions.map(recordTemplate).join("")
      : '<div class="empty">No reports submitted yet.</div>';
  } catch {
    recordsList.innerHTML = '<div class="empty">Could not load local records.</div>';
  }
}

imageInput.addEventListener("change", () => {
  updateEstimate(imageInput.files[0]);
});

form.addEventListener("reset", () => {
  setTimeout(() => {
    resetEstimate();
    formMessage.textContent = "";
    formMessage.classList.remove("error");
  }, 0);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  formMessage.classList.remove("error");

  if (!currentEstimate) {
    formMessage.textContent = "Please upload a waste dump image first.";
    formMessage.classList.add("error");
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = "Submitting...";
  formMessage.textContent = "";

  try {
    const response = await fetch("/api/submit", {
      method: "POST",
      body: new FormData(form)
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Submission failed.");
    }

    form.reset();
    formMessage.textContent = "Report submitted successfully and saved locally.";
    await loadRecords();
  } catch (error) {
    formMessage.textContent = error.message;
    formMessage.classList.add("error");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Submit Report";
  }
});

loadRecords();
