const head = '<p><strong>{company_name}</strong><br>{company_address}</p><p style="text-align: right">Date: {date}</p>';
const sign = '<p></p><p>For <strong>{company_name}</strong></p><p></p><p>Authorised signatory</p>';

/** Used until an admin edits a letter, and again after "Reset to default". */
export const DEFAULT_LETTERS = {
  offer: {
    title: 'Offer of employment',
    body: `${head}<p>Dear {employee_name},</p><p>We are pleased to offer you the position of <strong>{designation}</strong> in the {department} department at {company_name}.</p><ul><li><p>Date of joining: <strong>{joining_date}</strong></p></li><li><p>Salary: <strong>{salary}</strong></p></li></ul><p>This offer is subject to verification of your documents. Please sign and return a copy of this letter to confirm your acceptance.</p><p>We look forward to working with you.</p>${sign}<p></p><p>Accepted by: ______________________ Date: ______________</p>`,
  },
  joining: {
    title: 'Joining letter',
    body: `${head}<p>Dear {employee_name},</p><p>Welcome to {company_name}. We confirm that you have joined us as <strong>{designation}</strong> in the {department} department with effect from <strong>{joining_date}</strong>.</p><p>Your salary is {salary}. You will be bound by the policies of the firm, including the confidentiality of client information.</p><p>We wish you a rewarding career with us.</p>${sign}`,
  },
  experience: {
    title: 'Experience certificate',
    body: `${head}<h2 style="text-align: center">To whom it may concern</h2><p>This is to certify that <strong>{employee_name}</strong> worked with {company_name} as <strong>{designation}</strong> in the {department} department from {joining_date} to {last_working_date}.</p><p>During this period we found their work and conduct satisfactory. We wish them success in the future.</p>${sign}`,
  },
  noc: {
    title: 'No objection certificate',
    body: `${head}<h2 style="text-align: center">No objection certificate</h2><p>This is to certify that <strong>{employee_name}</strong> has been working with {company_name} as <strong>{designation}</strong> in the {department} department since {joining_date}.</p><p>We have no objection to this certificate being used for the purpose for which {employee_name} has requested it. It is issued at their request, without any liability on the part of the firm.</p>${sign}`,
  },
};
