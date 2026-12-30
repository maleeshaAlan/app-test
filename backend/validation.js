function studentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("Send a JSON student object.");
  const { studentId, name, email, course, age } = input;
  const text = (value, field, max) => {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max)
      throw bad(field + " must be 1-" + max + " characters.");
    return value.trim();
  };
  const record = { studentId: text(studentId, "Student ID", 30).toUpperCase(),
    name: text(name, "Name", 100), email: text(email, "Email", 150).toLowerCase(),
    course: text(course, "Course", 100), age };
  if (!/^[A-Z0-9_-]+$/.test(record.studentId)) throw bad("Student ID must use letters, digits, hyphens or underscores.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) throw bad("Enter a valid email.");
  if (!Number.isInteger(age) || age < 1 || age > 120) throw bad("Age must be an integer from 1 to 120.");
  return record;
}
function bad(message) { return Object.assign(new Error(message), { status: 400 }); }
function validId(id) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw bad("Invalid MongoDB document ID.");
  return id;
}
module.exports = { studentInput, validId, bad };
