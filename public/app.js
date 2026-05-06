const form = document.getElementById("generator-form");
const submitBtn = document.getElementById("submit-btn");
const statusEl = document.getElementById("status");
const resumeOutput = document.getElementById("resume-output");
const coverLetterOutput = document.getElementById("cover-letter-output");
const recruiterNoteOutput = document.getElementById("recruiter-note-output");

function setStatus(text, type = "") {
  statusEl.className = `status ${type}`;
  statusEl.textContent = text;
}

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  if (isLoading) {
    submitBtn.innerHTML =
      '<span class="spinner"></span>Generating — this may take 30-60 seconds';
  } else {
    submitBtn.textContent = "Generate tailored CV & cover letter";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  resumeOutput.value = "";
  coverLetterOutput.value = "";
  recruiterNoteOutput.value = "";
  setStatus("");
  setLoading(true);

  try {
    const formData = new FormData(form);
    const response = await fetch("/api/generate", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `Server returned ${response.status}`);
    }

    resumeOutput.value = data.tailored_resume || "";
    coverLetterOutput.value = data.cover_letter || "";
    recruiterNoteOutput.value = data.recruiter_note || "";
    setStatus("Done. Review, edit and tailor further before sending.", "success");
  } catch (err) {
    setStatus(err.message || "Something went wrong.", "error");
  } finally {
    setLoading(false);
  }
});

document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const target = document.getElementById(btn.dataset.target);
    if (!target || !target.value) return;
    try {
      await navigator.clipboard.writeText(target.value);
      const original = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => {
        btn.textContent = original;
      }, 1400);
    } catch {
      target.select();
      document.execCommand("copy");
    }
  });
});
