// File: Code.gs
/**
 * ============================================================
 * Google Apps Script Backend for 45th WB PEDICON 2026
 * IAP Howrah
 * ============================================================
 *
 * Publish > Deploy as Web App
 * Execute as: Me
 * Who has access: Anyone
 */

// ============================================================
// CONFIGURATION
// ============================================================

const SHEET_ID = '1eInxOSekHiXioWPf8BGDLxCO_2f2nSz-qQNa46Npz3g';

const CONF_PREFIX = 'WBP26'; // ID Prefix (e.g. WBP26-0001)

// Email configuration
const EMAIL_FROM_NAME = '45th WB PEDICON 2026 — IAP Howrah';

// CC address — add multiple emails separated by commas
const EMAIL_CC = 'mukherjeerohit301@gmail.com';

// Email address that will receive backend failure alerts
const FAILURE_EMAIL = 'mukherjeerohit301@gmail.com';

// Google Drive Folder ID to store generated QR codes and uploaded documents.
// >>> CONFIRM THIS IS THE CORRECT, CURRENTLY-VALID FOLDER YOU OWN/HAVE EDIT ACCESS TO. <<<
// This value has flip-flopped between two different IDs across recent edits —
// pick the real one and leave it alone.
const UPLOAD_FOLDER_ID = '1BKUq5rWxkEiz5EEfZ_RkQJKzcatPNRzC';

// ------------------------------------------------------------
// DELEGATE PORTAL (login + dashboard uploads)
// ------------------------------------------------------------

// Name of the sheet tab that logs every file a delegate uploads
const UPLOADS_SHEET_NAME = 'Uploads';

// Name of the sheet tab that stores IAP Membership numbers
const IAP_MEMBERSHIPS_SHEET_NAME = 'IAP_Memberships';

// Name of the sheet tab that stores dedicated Workshop Registrations
const WORKSHOPS_SHEET_NAME = 'Workshops';

// false = uploaded files stay private (only the Drive owner and people the
//         folder is shared with can open them). Recommended, because ID
//         documents are sensitive.
// true  = anyone with the file link can view it.
const SHARE_UPLOADS_BY_LINK = false;

// Upload rules (keep in sync with dashboard.html)
const MAX_IMAGE_BYTES    = 5 * 1024 * 1024;
const MAX_ABSTRACT_BYTES = 10 * 1024 * 1024;
const IMAGE_EXTENSIONS    = ['jpg', 'jpeg', 'png', 'webp'];
const ABSTRACT_EXTENSIONS = ['doc', 'docx', 'ppt', 'pptx'];

// Registrations sheet: new columns added for the portal (1-based)
// A-S already exist. T-X are created automatically the first time they are needed.
const COL_MOBILE          = 4;   // D
const COL_IDENTITY_URL    = 20;  // T  ID / photo file (first upload)
const COL_DECLARATION     = 21;  // U  Yes when the delegate ticked the declaration
const COL_DECLARATION_AT  = 22;  // V
const COL_ABSTRACT_URL    = 23;  // W  latest abstract
const COL_ABSTRACT_AT     = 24;  // X
const COL_IAP_MEMBERSHIP  = 25;  // Y  IAP membership number
const COL_WORKSHOP        = 26;  // Z  Workshop name
const PORTAL_HEADERS = [
  'ID / Photo URL',
  'Declaration Accepted',
  'Declaration Time',
  'Abstract URL',
  'Abstract Uploaded At',
  'IAP Membership Number',
  'Workshop'
];


// ============================================================
// HANDLE INCOMING REQUESTS
// ============================================================

function doPost(e) {
  try {

    // Make sure request data exists
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('No data received');
    }

    const data = JSON.parse(e.postData.contents);
    const action = data.action;

    if (action === 'register') {
      return handleRegistration(data);
    }

    else if (action === 'contact') {
      return handleContact(data);
    }

    else if (action === 'lookup') {
      return handleLookup(data);
    }

    else if (action === 'login') {
      return handleLogin(data);
    }

    else if (action === 'profile') {
      return handleProfile(data);
    }

    else if (action === 'upload') {
      return handleUpload(data);
    }

    else if (action === 'saveIapMembership') {
      return handleSaveIapMembership(data);
    }

    else if (action === 'fetchRegistration') {
      return handleFetchRegistration(data);
    }

    else if (action === 'registerWorkshop') {
      return handleRegisterWorkshop(data);
    }

    return createJsonResponse({
      success: false,
      message: 'Invalid action'
    });

  } catch (err) {

    // Log error
    console.error('Global Error:', err);

    // Send failure notification
    sendFailureEmail(
      err,
      e && e.postData
        ? e.postData.contents
        : 'No request data received'
    );

    return createJsonResponse({
      success: false,
      message: 'Server Error: ' + err.toString()
    });
  }
}


// ============================================================
// REGISTRATION HANDLER
// ============================================================

function handleRegistration(data) {

  const ss = SpreadsheetApp.openById(SHEET_ID);

  // ----------------------------------------------------------
  // Ensure "Registrations" sheet exists
  // ----------------------------------------------------------

  let sheet = ss.getSheetByName('Registrations');

  if (!sheet) {

    sheet = ss.insertSheet('Registrations');

    sheet.appendRow([
      'Registration ID',
      'Timestamp',
      'Name',
      'Mobile',
      'Alternate Number',
      'Email',
      'Category',
      'Institution',
      'Designation',
      'Registration Fee',
      'Registration Period',
      'Payment Status',
      'Payment ID',
      'Is Free',
      'QR Code URL',
      'Notes',
      'Uploaded Docs',
      'Action',
      'Status',
      'ID / Photo URL',
      'Declaration Accepted',
      'Declaration Time',
      'Abstract URL',
      'Abstract Uploaded At'
    ]);

    sheet.getRange('A1:X1').setFontWeight('bold');
  }


  try {

    // --------------------------------------------------------
    // 1. Check for duplicates
    // Same email OR mobile
    // --------------------------------------------------------

    const dataRange = sheet.getDataRange().getValues();

    for (let i = 1; i < dataRange.length; i++) {

      const row = dataRange[i];

      const existingId = row[0];
      const existingMobile = row[3];
      const existingEmail = row[5];

      if (
        existingEmail &&
        data.email &&
        existingEmail.toString().toLowerCase() ===
        data.email.toString().toLowerCase()
      ) {

        return createJsonResponse({
          success: false,
          duplicate: true,
          regId: existingId,
          message:
            'Registration already exists for this email or mobile number.'
        });
      }

      if (
        existingMobile &&
        data.mobile &&
        existingMobile.toString() === data.mobile.toString()
      ) {

        return createJsonResponse({
          success: false,
          duplicate: true,
          regId: existingId,
          message:
            'Registration already exists for this email or mobile number.'
        });
      }
    }


    // --------------------------------------------------------
    // 2. Generate Registration ID
    // --------------------------------------------------------

    const lastRow = sheet.getLastRow();

    let nextNumber = 1;

    if (lastRow > 1) {

      const lastId = sheet
        .getRange(lastRow, 1)
        .getValue()
        .toString();

      const idParts = lastId.split('-');

      const previousNumber = parseInt(idParts[1], 10);

      if (!isNaN(previousNumber)) {
        nextNumber = previousNumber + 1;
      }
    }

    const regId =
      CONF_PREFIX +
      '-' +
      nextNumber.toString().padStart(4, '0');


    // --------------------------------------------------------
    // 3. Registration details
    // --------------------------------------------------------

    const timestamp = new Date();

    const paymentStatus =
      data.isFree
        ? 'Confirmed (Free)'
        : 'Confirmed (Paid)';


    // --------------------------------------------------------
    // 3.5 Generate QR Code and Save to Google Drive
    // FIX: the URL is now captured immediately after createFile()
    // succeeds. setSharing() runs in its OWN try/catch so a sharing
    // failure (e.g. domain / Shared-Drive policy) can never wipe out
    // a link that Drive already has. Worst case: the file is private
    // to the folder owner, but the link is still saved correctly.
    // --------------------------------------------------------
    var qrText = '45th WB PEDICON 2026\nReg ID: ' + regId + '\nName: ' + (data.name || '') +
      '\nCategory: ' + (data.category || '') + '\nAmount: Rs.' + (data.amount || 0);
    var qrApiUrl = 'https://quickchart.io/qr?text=' + encodeURIComponent(qrText) + '&margin=2&size=300';
    var savedQrUrl = qrApiUrl;
    var qrFileId = null;

    try {
      if (UPLOAD_FOLDER_ID) {
        var qrResponse = UrlFetchApp.fetch(qrApiUrl);
        var qrBlob = qrResponse.getBlob().getAs(MimeType.PNG).setName('QR_' + regId + '.png');
        var qrParentFolder = DriveApp.getFolderById(UPLOAD_FOLDER_ID);
        var qrFolders = qrParentFolder.getFoldersByName('QR');
        var qrFolder = qrFolders.hasNext() ? qrFolders.next() : qrParentFolder.createFolder('QR');
        var qrFile = qrFolder.createFile(qrBlob);

        // Capture the real link and ID FIRST, before anything that can throw.
        savedQrUrl = qrFile.getUrl();
        qrFileId = qrFile.getId();

        // Sharing is best-effort — if it fails, we still keep the URL above.
        try {
          qrFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (qrShareErr) {
          console.error('QR sharing failed (URL kept anyway): ' + qrShareErr.toString());
        }
      }
    } catch (qrErr) {
      console.error('QR save failed: ' + qrErr.toString());
      // savedQrUrl stays as the quickchart.io fallback URL set above.
    }

    // --------------------------------------------------------
    // 3.6 Process Document Upload
    // FIX: same pattern — capture the URL before setSharing(),
    // and isolate setSharing() so it can't overwrite savedDocUrl.
    // --------------------------------------------------------
    var savedDocUrl = '';
    if (data.docData) {
      try {
        var decodedDoc = Utilities.base64Decode(data.docData);
        // Stored name: RegID_originalname.ext  (e.g. WBP26-0001_xyz.pdf)
        var storedDocName = regId + '_' + safeFileName(data.docName);
        var docBlob = Utilities.newBlob(decodedDoc, data.docMimeType, storedDocName);
        if (UPLOAD_FOLDER_ID) {
          var docParentFolder = DriveApp.getFolderById(UPLOAD_FOLDER_ID);
          var docFolders = docParentFolder.getFoldersByName('Documents');
          var docFolder = docFolders.hasNext() ? docFolders.next() : docParentFolder.createFolder('Documents');
          var docFile = docFolder.createFile(docBlob);

          // Capture the real link FIRST, before anything that can throw.
          savedDocUrl = docFile.getUrl();

          // Sharing is best-effort — if it fails, we still keep the URL above.
          try {
            docFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
          } catch (docShareErr) {
            console.error('Document sharing failed (URL kept anyway): ' + docShareErr.toString());
          }
        }
      } catch (docErr) {
        console.error('Document save failed: ' + docErr.toString());
        savedDocUrl = 'Upload Failed: ' + docErr.toString();
      }
    }

    // --------------------------------------------------------
    // 4. Append registration to Sheet
    // --------------------------------------------------------
    sheet.appendRow([
      regId,
      timestamp,
      data.name || '',
      data.mobile || '',
      data.altMobile || '',
      data.email || '',
      data.category || '',
      data.institution || '',
      data.designation || '',
      data.amount || 0,
      data.period || '',
      paymentStatus,
      data.paymentId || '',
      data.isFree ? 'Yes' : 'No',
      savedQrUrl,
      '', // Notes
      savedDocUrl,
      '', // Action
      qrFileId // Temporarily store QR ID in Status column for easy retrieval on delete
    ]);

    // If workshop selected during initial registration, record in column Z (COL_WORKSHOP) & log to Workshops sheet
    const newRowNumber = sheet.getLastRow();
    if (data.workshop) {
      try {
        if (sheet.getMaxColumns() < COL_WORKSHOP) {
          sheet.insertColumnsAfter(sheet.getMaxColumns(), COL_WORKSHOP - sheet.getMaxColumns());
        }
        sheet.getRange(newRowNumber, COL_WORKSHOP).setValue(data.workshop);
        appendWorkshopLog(regId, data.name || '', data.mobile || '', data.email || '', data.category || '', data.workshop, data.workshopFee || 0, data.paymentId || '');
      } catch (wsErr) {
        console.error('Failed to save initial workshop to sheet: ' + wsErr.toString());
      }
    }

    // --------------------------------------------------------
    // 5. Send Acknowledgment Email
    // --------------------------------------------------------
    try {
      // All categories (including Faculty) receive the acknowledgment email.
      sendAcknowledgmentEmail(regId, data);
    } catch (emailErr) {
      console.error('Acknowledgment email failed:', emailErr);

      // Notify admin about email failure
      sendFailureEmail(
        emailErr,
        JSON.stringify({
          type: 'CONFIRMATION_EMAIL_FAILURE',
          registrationId: regId,
          registrationData: data
        })
      );
    }


    // --------------------------------------------------------
    // 6. Return success
    // --------------------------------------------------------

    return createJsonResponse({

      success: true,

      regId: regId

    });


  } catch (err) {

    // --------------------------------------------------------
    // Registration-level failure
    // --------------------------------------------------------

    console.error(
      'Registration Error:',
      err
    );


    // Send failure alert
    sendFailureEmail(
      err,
      JSON.stringify(data)
    );


    return createJsonResponse({

      success: false,

      message:
        'Registration failed: ' +
        err.toString()

    });
  }
}


// ============================================================
// LOOKUP HANDLER
// ============================================================

function handleLookup(data) {

  const ss = SpreadsheetApp.openById(SHEET_ID);

  const sheet =
    ss.getSheetByName('Registrations');

  if (!sheet) {

    return createJsonResponse({
      success: false,
      notFound: true
    });
  }


  const rows =
    sheet.getDataRange().getValues();


  const searchId =
    data.regId
      .trim()
      .toUpperCase();

  const contact =
    data.contact
      .trim()
      .toLowerCase();


  for (let i = 1; i < rows.length; i++) {

    const row = rows[i];

    const rowId =
      row[0]
        .toString()
        .toUpperCase();

    const rowMobile =
      row[3]
        .toString();

    const rowEmail =
      row[5]
        .toString()
        .toLowerCase();


    if (
      rowId === searchId &&
      (
        rowMobile === contact ||
        rowEmail === contact
      )
    ) {

      return createJsonResponse({

        success: true,

        registration: {

          regId: row[0],

          name: row[2],

          mobile: row[3],

          email: row[5],

          category: row[6],

          institution: row[7],

          designation: row[8],

          amount: row[9],

          paymentStatus: row[11],

          isFree: row[13] === 'Yes'

        }

      });
    }
  }


  return createJsonResponse({
    success: false,
    notFound: true
  });
}

// ============================================================
// FETCH REGISTRATION HANDLER (FOR ALREADY REGISTERED ATTENDEES)
// ============================================================
function handleFetchRegistration(data) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Registrations');
    if (!sheet || sheet.getLastRow() < 2) {
      return createJsonResponse({
        success: false,
        message: 'No registrations found in database.'
      });
    }

    const inputPhone = normalizePhone(data.phone || data.mobile || '');
    const inputEmail = String(data.email || '').trim().toLowerCase();
    const inputRegId = String(data.regId || '').trim().toUpperCase();

    if (!inputPhone || !inputEmail) {
      return createJsonResponse({
        success: false,
        message: 'Please provide both phone number and email address.'
      });
    }

    const maxCols = Math.max(sheet.getLastColumn(), COL_WORKSHOP);
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, maxCols).getValues();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowId = String(row[0] || '').trim().toUpperCase();
      const rowPhone = normalizePhone(row[COL_MOBILE - 1]);
      const rowEmail = String(row[5] || '').trim().toLowerCase();

      // If regId was supplied, it must match.
      if (inputRegId && rowId !== inputRegId) {
        continue;
      }

      // Check phone AND email match
      if (rowPhone === inputPhone && rowEmail === inputEmail) {
        const existingWorkshop = String(row[COL_WORKSHOP - 1] || '').trim();

        return createJsonResponse({
          success: true,
          registration: {
            regId: rowId,
            name: String(row[2] || ''),
            mobile: String(row[3] || ''),
            email: String(row[5] || ''),
            category: String(row[6] || ''),
            institution: String(row[7] || ''),
            designation: String(row[8] || ''),
            amount: Number(row[9]) || 0,
            paymentStatus: String(row[11] || ''),
            isFree: row[13] === 'Yes',
            workshop: existingWorkshop
          }
        });
      }
    }

    return createJsonResponse({
      success: false,
      message: 'No matching conference registration found with this phone number and email.'
    });

  } catch (err) {
    console.error('handleFetchRegistration error:', err);
    return createJsonResponse({
      success: false,
      message: 'Error fetching registration: ' + err.toString()
    });
  }
}

// ============================================================
// WORKSHOP LOGGING HELPER
// ============================================================
function appendWorkshopLog(regId, name, phone, email, category, workshopName, fee, paymentId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let wsSheet = ss.getSheetByName(WORKSHOPS_SHEET_NAME);
    if (!wsSheet) {
      wsSheet = ss.insertSheet(WORKSHOPS_SHEET_NAME);
      wsSheet.appendRow([
        'Timestamp',
        'Registration ID',
        'Name',
        'Mobile',
        'Email',
        'Category',
        'Workshop',
        'Workshop Fee',
        'Payment ID',
        'Status'
      ]);
      wsSheet.getRange('A1:J1').setFontWeight('bold');
    }

    wsSheet.appendRow([
      new Date(),
      regId || '',
      name || '',
      phone || '',
      email || '',
      category || '',
      workshopName || '',
      fee || 0,
      paymentId || '',
      'Confirmed'
    ]);
  } catch (e) {
    console.error('appendWorkshopLog error:', e);
  }
}

// ============================================================
// REGISTER WORKSHOP (FOR ALREADY REGISTERED USERS)
// ============================================================
function handleRegisterWorkshop(data) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Registrations');
    if (!sheet) {
      return createJsonResponse({
        success: false,
        message: 'Registrations sheet not found.'
      });
    }

    const regId = String(data.regId || '').trim().toUpperCase();
    const phone = normalizePhone(data.phone || data.mobile);
    const email = String(data.email || '').trim().toLowerCase();
    const workshop = String(data.workshop || '').trim();
    const workshopFee = Number(data.workshopFee) || 0;
    const paymentId = String(data.paymentId || '').trim();

    if (!regId || !phone || !email || !workshop) {
      return createJsonResponse({
        success: false,
        message: 'Missing required parameters for workshop registration.'
      });
    }

    // Ensure grid is wide enough for column Z
    if (sheet.getMaxColumns() < COL_WORKSHOP) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), COL_WORKSHOP - sheet.getMaxColumns());
    }

    const maxCols = Math.max(sheet.getLastColumn(), COL_WORKSHOP);
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, maxCols).getValues();
    let targetRow = -1;
    let registrant = null;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rId = String(row[0] || '').trim().toUpperCase();
      const rPhone = normalizePhone(row[COL_MOBILE - 1]);
      const rEmail = String(row[5] || '').trim().toLowerCase();

      if (rId === regId && (rPhone === phone || rEmail === email)) {
        targetRow = i + 2; // 1-based, skipping header
        registrant = {
          regId: rId,
          name: String(row[2] || ''),
          mobile: String(row[3] || ''),
          email: String(row[5] || ''),
          category: String(row[6] || ''),
          institution: String(row[7] || ''),
          designation: String(row[8] || ''),
          currentWorkshop: String(row[COL_WORKSHOP - 1] || '').trim(),
          amount: Number(row[9]) || 0
        };
        break;
      }
    }

    if (targetRow === -1 || !registrant) {
      return createJsonResponse({
        success: false,
        message: 'Could not authenticate conference registration. Workshop requires conference registration.'
      });
    }

    // Combine or set workshop name in Registrations sheet column Z
    let updatedWorkshop = workshop;
    if (registrant.currentWorkshop && registrant.currentWorkshop !== 'None' && registrant.currentWorkshop !== workshop) {
      updatedWorkshop = registrant.currentWorkshop + ', ' + workshop;
    }
    sheet.getRange(targetRow, COL_WORKSHOP).setValue(updatedWorkshop);

    // Also update notes in Column P (16) to keep an audit trail of add-on payments
    const existingNotes = String(sheet.getRange(targetRow, 16).getValue() || '');
    const newNote = `[Workshop Added: ${workshop} | Fee: Rs.${workshopFee} | PayId: ${paymentId} | ${new Date().toISOString()}]`;
    sheet.getRange(targetRow, 16).setValue(existingNotes ? existingNotes + '\n' + newNote : newNote);

    // Append to dedicated Workshops sheet
    appendWorkshopLog(
      regId,
      registrant.name,
      registrant.mobile,
      registrant.email,
      registrant.category,
      workshop,
      workshopFee,
      paymentId
    );

    // Send Workshop Confirmation Email
    try {
      sendWorkshopConfirmationEmail(regId, registrant, workshop, workshopFee, paymentId);
    } catch (eMailErr) {
      console.error('Workshop email failure:', eMailErr);
      sendFailureEmail(eMailErr, JSON.stringify({
        type: 'WORKSHOP_EMAIL_FAILURE',
        regId: regId,
        workshop: workshop
      }));
    }

    return createJsonResponse({
      success: true,
      regId: regId,
      workshop: updatedWorkshop,
      message: 'Workshop registration confirmed successfully.'
    });

  } catch (err) {
    console.error('handleRegisterWorkshop error:', err);
    sendFailureEmail(err, JSON.stringify(data));
    return createJsonResponse({
      success: false,
      message: 'Failed to record workshop: ' + err.toString()
    });
  }
}

// ============================================================
// SEND WORKSHOP CONFIRMATION EMAIL
// ============================================================
// Workshop venue/date lookup, keyed by workshop name as sent from the site.
// Keep in sync with WORKSHOP_CONFIG in script.js.
const WORKSHOP_VENUES = {
  'Adolescent Workshop': { date: '18th December 2026', venue: 'B R Singh Hospital Auditorium' },
  'Nephrology Workshop': { date: '18th December 2026', venue: 'Neotia Bhagirathi Women and Child Care Centre, New Town' },
  'PEDIATRIC RADIOLOGY WORKSHOP': { date: '18th December 2026', venue: 'RIVERA BANQUET, Opposite Howrah Railway Museum' }
};

function getWorkshopDetails(workshopName) {
  const key = String(workshopName || '').trim();
  return WORKSHOP_VENUES[key] || { date: '18th December 2026', venue: 'See workshop details on the conference website' };
}

function sendWorkshopConfirmationEmail(regId, registrant, workshopName, fee, paymentId) {
  const subject = `Workshop Registration Confirmed - 45th WB PEDICON 2026 [${regId}]`;

  const plainBody = `Dear ${registrant.name || 'Participant'},

You have already registered for the 45th WB PEDICON 2026 Conference.

Your registration for the following workshop is now confirmed:
─────────────────────────────────────────────────
Registration ID   : ${regId}
Workshop          : ${workshopName}
Date              : ${getWorkshopDetails(workshopName).date}
Venue             : ${getWorkshopDetails(workshopName).venue}
Amount Paid       : ₹${fee}
Payment ID        : ${paymentId || 'N/A'}
Status            : Confirmed
─────────────────────────────────────────────────

Please present your Registration ID (${regId}) or your conference QR code during entry at the workshop venue.

If you have any questions, feel free to contact the organizing committee at 98303 67423.

Warm regards,
Organizing Committee
45th WB PEDICON 2026
IAP Howrah
`;

  const htmlBody = plainBody.replace(/\n/g, '<br>');

  const emailOptions = {
    to: registrant.email,
    name: EMAIL_FROM_NAME,
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody
  };

  if (EMAIL_CC && EMAIL_CC.toString().trim().length > 0) {
    emailOptions.cc = EMAIL_CC;
  }

  MailApp.sendEmail(emailOptions);
}


// ============================================================
// DELEGATE PORTAL - LOGIN, PROFILE, UPLOADS
// ============================================================

const AUTH_FAILED_MESSAGE =
  'Registration ID and phone number do not match our records. ' +
  'If you do not know your Registration ID, please call 9830367423.';

// Keeps the last 10 digits, so "+91 98303 67423" and "9830367423" match.
function normalizePhone(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\D/g, '')
    .slice(-10);
}

// Returns the Registrations sheet with the portal headers guaranteed.
function getRegistrationsSheet() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Registrations');
  if (!sheet) return null;

  // Make sure the grid is wide enough for columns T:Z
  if (sheet.getMaxColumns() < COL_WORKSHOP) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), COL_WORKSHOP - sheet.getMaxColumns());
  }

  const headerCell = sheet.getRange(1, COL_IDENTITY_URL, 1, PORTAL_HEADERS.length);
  const existing = headerCell.getValues()[0];
  if (existing.join('') === '') {
    headerCell.setValues([PORTAL_HEADERS]).setFontWeight('bold');
  } else if (existing.length < PORTAL_HEADERS.length || !existing[PORTAL_HEADERS.length - 1]) {
    headerCell.setValues([PORTAL_HEADERS]).setFontWeight('bold');
  }
  return sheet;
}

// Finds the registrant by Registration ID + phone. Returns null when not found.
// Rows whose ID was cleared by a "reject" action can never match.
function authenticate(regId, phone) {
  const id = String(regId || '').trim().toUpperCase();
  const mobile = normalizePhone(phone);
  if (!id || mobile.length !== 10) return null;

  const sheet = getRegistrationsSheet();
  if (!sheet) return null;

  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const rowId = String(rows[i][0] || '').trim().toUpperCase();
    if (rowId && rowId === id && normalizePhone(rows[i][COL_MOBILE - 1]) === mobile) {
      return { sheet: sheet, rowNumber: i + 1 };
    }
  }
  return null;
}

// Reads one row fresh from the sheet and shapes it for the dashboard.
function buildProfile(sheet, rowNumber) {
  const width = Math.max(sheet.getLastColumn(), COL_IAP_MEMBERSHIP);
  const row = sheet.getRange(rowNumber, 1, 1, width).getValues()[0];
  const at = function (col) { return row[col - 1]; };
  const regId = String(row[0]);

  // Read IAP membership from column Y or from dedicated IAP_Memberships sheet
  const iapMemberNo = String(at(COL_IAP_MEMBERSHIP) || readIapMembership(regId) || '').trim();

  return {
    regId: regId,
    name: String(row[2] || ''),
    mobile: String(row[3] || ''),
    email: String(row[5] || ''),
    category: String(row[6] || ''),
    amount: Number(row[9]) || 0,
    isFree: row[13] === 'Yes',
    paymentStatus: String(row[11] || ''),
    iapMembership: iapMemberNo,
    hasIapMembership: iapMemberNo !== '',
    hasIdentity: String(at(COL_IDENTITY_URL) || '') !== '',
    declarationAccepted: String(at(COL_DECLARATION) || '') === 'Yes',
    abstractSubmitted: String(at(COL_ABSTRACT_URL) || '') !== '',
    uploads: readUploads(regId)
  };
}

// File names and dates only. File links are deliberately not sent to the browser.
function readUploads(regId) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const log = ss.getSheetByName(UPLOADS_SHEET_NAME);
  if (!log || log.getLastRow() < 2) return [];

  const rows = log.getRange(2, 1, log.getLastRow() - 1, 5).getValues();
  const out = [];
  rows.forEach(function (r) {
    if (String(r[1]).toUpperCase() === String(regId).toUpperCase()) {
      out.push({
        uploadedAt: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
        type: String(r[3]),
        fileName: String(r[4])
      });
    }
  });
  return out;
}

function appendUploadLog(regId, name, type, fileName, fileUrl, fileId) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let log = ss.getSheetByName(UPLOADS_SHEET_NAME);
  if (!log) {
    log = ss.insertSheet(UPLOADS_SHEET_NAME);
    log.appendRow(['Timestamp', 'Registration ID', 'Name', 'Type', 'File Name', 'File URL', 'File ID']);
    log.getRange('A1:G1').setFontWeight('bold');
  }
  log.appendRow([new Date(), regId, name, type, fileName, fileUrl, fileId]);
}

function getUploadSubfolder(name) {
  const parent = DriveApp.getFolderById(UPLOAD_FOLDER_ID);
  const found = parent.getFoldersByName(name);
  return found.hasNext() ? found.next() : parent.createFolder(name);
}

function safeFileName(name) {
  return String(name || 'file').replace(/[^\w.\-]+/g, '_').substring(0, 80);
}

function getExtension(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

// ---------------- Login ----------------
function handleLogin(data) {
  const auth = authenticate(data.regId, data.phone);
  if (!auth) {
    return createJsonResponse({ success: false, code: 'AUTH_FAILED', message: AUTH_FAILED_MESSAGE });
  }
  const row = auth.sheet.getRange(auth.rowNumber, 1, 1, 6).getValues()[0];
  return createJsonResponse({
    success: true,
    regId: String(row[0]),
    name: String(row[2] || '')
  });
}

// ---------------- Profile (dashboard data straight from the sheet) ----------------
function handleProfile(data) {
  const auth = authenticate(data.regId, data.phone);
  if (!auth) {
    return createJsonResponse({ success: false, code: 'AUTH_FAILED', message: AUTH_FAILED_MESSAGE });
  }
  return createJsonResponse({ success: true, profile: buildProfile(auth.sheet, auth.rowNumber) });
}

// ---------------- IAP Membership Storage ----------------
// Reads existing membership number for a regId from the IAP_Memberships sheet
function readIapMembership(regId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const mSheet = ss.getSheetByName(IAP_MEMBERSHIPS_SHEET_NAME);
    if (!mSheet || mSheet.getLastRow() < 2) return '';

    const targetId = String(regId || '').trim().toUpperCase();
    const rows = mSheet.getRange(2, 1, mSheet.getLastRow() - 1, 7).getValues();
    // Headers: Timestamp (0), Registration ID (1), Name (2), Mobile (3), Email (4), Category (5), IAP Membership Number (6)
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][1]).trim().toUpperCase() === targetId) {
        return String(rows[i][6] || '').trim();
      }
    }
  } catch (e) {
    console.error('readIapMembership error:', e);
  }
  return '';
}

// Appends or updates IAP membership in dedicated sheet
function appendIapMembershipLog(regId, name, mobile, email, category, membershipNo) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sheet = ss.getSheetByName(IAP_MEMBERSHIPS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(IAP_MEMBERSHIPS_SHEET_NAME);
    sheet.appendRow([
      'Timestamp',
      'Registration ID',
      'Name',
      'Mobile Number',
      'Email',
      'Category',
      'IAP Membership Number'
    ]);
    sheet.getRange('A1:G1').setFontWeight('bold');
  }

  // Update existing row if present, else append new row
  const targetId = String(regId || '').trim().toUpperCase();
  const lastRow = sheet.getLastRow();
  let updated = false;

  if (lastRow > 1) {
    const rows = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim().toUpperCase() === targetId) {
        const rowIdx = i + 2;
        sheet.getRange(rowIdx, 1).setValue(new Date());
        sheet.getRange(rowIdx, 3).setValue(name);
        sheet.getRange(rowIdx, 4).setValue(mobile);
        sheet.getRange(rowIdx, 5).setValue(email);
        sheet.getRange(rowIdx, 6).setValue(category);
        sheet.getRange(rowIdx, 7).setValue(membershipNo);
        updated = true;
        break;
      }
    }
  }

  if (!updated) {
    sheet.appendRow([
      new Date(),
      regId,
      name,
      mobile,
      email,
      category,
      membershipNo
    ]);
  }
}

// Handler for saving IAP membership from delegate dashboard
function handleSaveIapMembership(data) {
  const auth = authenticate(data.regId, data.phone);
  if (!auth) {
    return createJsonResponse({ success: false, code: 'AUTH_FAILED', message: AUTH_FAILED_MESSAGE });
  }

  const membershipNo = String(data.iapMembership || '').trim();
  if (!membershipNo) {
    return createJsonResponse({ success: false, message: 'Please provide a valid IAP Membership number.' });
  }

  const sheet = auth.sheet;
  const rowNumber = auth.rowNumber;
  const profile = buildProfile(sheet, rowNumber);

  // 1. Save in column Y of Registrations sheet
  sheet.getRange(rowNumber, COL_IAP_MEMBERSHIP).setValue(membershipNo);

  // 2. Save in dedicated "IAP_Memberships" sheet with name, regId, mobile, email, category
  appendIapMembershipLog(
    profile.regId,
    profile.name,
    profile.mobile,
    profile.email,
    profile.category,
    membershipNo
  );

  return createJsonResponse({
    success: true,
    message: 'IAP Membership number saved successfully.',
    iapMembership: membershipNo,
    profile: buildProfile(sheet, rowNumber)
  });
}

// ---------------- Upload ----------------
// uploadType 'image'    : the first image is stored as the ID / photo, later ones as extra images
// uploadType 'abstract' : allowed only after the ID / photo exists AND the declaration is ticked
function handleUpload(data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return processUpload(data);
  } finally {
    lock.releaseLock();
  }
}

function processUpload(data) {
  const auth = authenticate(data.regId, data.phone);
  if (!auth) {
    return createJsonResponse({ success: false, code: 'AUTH_FAILED', message: AUTH_FAILED_MESSAGE });
  }

  const sheet = auth.sheet;
  const rowNumber = auth.rowNumber;
  const current = buildProfile(sheet, rowNumber);

  const fileName = String(data.filename || '');
  const extension = getExtension(fileName);
  const base64 = String(data.base64Data || '');
  if (!base64) {
    return createJsonResponse({ success: false, message: 'No file was received. Please try again.' });
  }
  const approxBytes = Math.floor(base64.length * 3 / 4);

  let type;
  if (data.uploadType === 'abstract') {
    type = 'abstract';

    if (!current.hasIdentity) {
      return createJsonResponse({
        success: false,
        message: 'Please upload your ID or photo before submitting an abstract.'
      });
    }
    if (data.declaration !== true) {
      return createJsonResponse({
        success: false,
        message: 'Please accept the declaration before submitting your abstract.'
      });
    }
    if (ABSTRACT_EXTENSIONS.indexOf(extension) === -1) {
      return createJsonResponse({ success: false, message: 'Abstract must be a PPT, PPTX, DOC or DOCX file.' });
    }
    if (approxBytes > MAX_ABSTRACT_BYTES) {
      return createJsonResponse({ success: false, message: 'Abstract file is larger than 10 MB.' });
    }

  } else if (data.uploadType === 'image') {
    // The first image a delegate ever uploads is their identity proof.
    type = current.hasIdentity ? 'image' : 'identity';

    if (IMAGE_EXTENSIONS.indexOf(extension) === -1) {
      return createJsonResponse({ success: false, message: 'Image must be a JPG, PNG or WebP file.' });
    }
    if (approxBytes > MAX_IMAGE_BYTES) {
      return createJsonResponse({ success: false, message: 'Image is larger than 5 MB.' });
    }

  } else {
    return createJsonResponse({ success: false, message: 'Unknown upload type.' });
  }

  // ---- Save to Google Drive ----
  const folderName = type === 'abstract' ? 'Abstracts' : (type === 'identity' ? 'Identity' : 'Images');
  const stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd-HHmmss');
  const storedName = current.regId + '_' + type + '_' + stamp + '_' + safeFileName(fileName);

  let file;
  let url;
  try {
    const bytes = Utilities.base64Decode(base64);
    const blob = Utilities.newBlob(bytes, data.mimeType || 'application/octet-stream', storedName);
    file = getUploadSubfolder(folderName).createFile(blob);

    // Capture the URL FIRST, before any sharing attempt.
    url = file.getUrl();

    if (SHARE_UPLOADS_BY_LINK) {
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (shareErr) {
        console.error('Portal upload sharing failed (URL kept anyway): ' + shareErr.toString());
      }
    }
  } catch (err) {
    console.error('Upload save failed:', err);
    sendFailureEmail(err, JSON.stringify({ type: 'UPLOAD_FAILURE', regId: current.regId, fileName: fileName }));
    return createJsonResponse({ success: false, message: 'The file could not be saved. Please try again in a moment.' });
  }

  // ---- Record in the sheet ----
  const now = new Date();

  if (type === 'identity') {
    sheet.getRange(rowNumber, COL_IDENTITY_URL).setValue(url);
  } else if (type === 'abstract') {
    sheet.getRange(rowNumber, COL_DECLARATION).setValue('Yes');
    sheet.getRange(rowNumber, COL_DECLARATION_AT).setValue(now);
    sheet.getRange(rowNumber, COL_ABSTRACT_URL).setValue(url);
    sheet.getRange(rowNumber, COL_ABSTRACT_AT).setValue(now);
  }
  appendUploadLog(current.regId, current.name, type, fileName, url, file.getId());

  return createJsonResponse({
    success: true,
    type: type,
    profile: buildProfile(sheet, rowNumber)
  });
}


// ============================================================
// CONTACT FORM HANDLER
// ============================================================

function handleContact(data) {

  try {

    const ss =
      SpreadsheetApp.openById(SHEET_ID);


    // --------------------------------------------------------
    // Ensure Contacts sheet exists
    // --------------------------------------------------------

    let sheet =
      ss.getSheetByName('Contacts');


    if (!sheet) {

      sheet =
        ss.insertSheet('Contacts');

      sheet.appendRow([
        'Timestamp',
        'Name',
        'Email',
        'Mobile',
        'Subject',
        'Message'
      ]);

      sheet
        .getRange('A1:F1')
        .setFontWeight('bold');
    }


    // --------------------------------------------------------
    // Save contact request
    // --------------------------------------------------------

    sheet.appendRow([

      new Date(),

      data.name || '',

      data.email || '',

      data.mobile || '',

      data.subject || '',

      data.message || ''

    ]);


    return createJsonResponse({

      success: true

    });


  } catch (err) {

    // --------------------------------------------------------
    // Contact form failure notification
    // --------------------------------------------------------

    console.error(
      'Contact Form Error:',
      err
    );


    sendFailureEmail(
      err,
      JSON.stringify(data)
    );


    return createJsonResponse({

      success: false,

      message:
        'Failed to submit contact form.'

    });
  }
}


// ============================================================
// SEND ACKNOWLEDGMENT EMAIL
// ============================================================

function sendAcknowledgmentEmail(regId, data) {
  const subject = `Registration Received - 45th WB PEDICON 2026`;

  const plainBody = `Dear ${data.name || 'Participant'},

We have received your registration for the 45th WB PEDICON 2026.
We will confirm your registration within 48H over mail.
If you receive no confirmation mail, please contact support.

Your Registration Details:
─────────────────────────────────
Registration ID : ${regId}
Category        : ${data.category || ''}
${data.workshop ? 'Workshop        : ' + data.workshop + '\n' : ''}Amount Paid     : ₹${data.amount || 0}
Payment ID      : ${data.paymentId || 'N/A'}
─────────────────────────────────

Regards,
Organizing Committee
45th WB PEDICON 2026
`;

  var htmlBody = plainBody.replace(/\n/g, '<br>');

  const emailOptions = {
    to: data.email,
    name: EMAIL_FROM_NAME,
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody
  };

  MailApp.sendEmail(emailOptions);
}


// ============================================================
// ON EDIT TRIGGER (MANUAL CONFIRMATION / REJECTION)
// ============================================================

function onSpreadsheetEdit(e) {
  if (!e || !e.range) return;

  const sheet = e.range.getSheet();
  if (sheet.getName() !== 'Registrations') return;

  const col = e.range.getColumn();
  if (col !== 18) return; // Action column (R)

  const val = (e.value || '').toLowerCase().trim();
  if (val !== 'send' && val !== 'reject') return;

  const row = e.range.getRow();
  if (row <= 1) return;

  // Set status to pending
  sheet.getRange(row, 19).setValue('Pending (1 min delay)...');

  // Schedule trigger for 1 minute from now
  const trigger = ScriptApp.newTrigger('processActionTrigger')
    .timeBased()
    .after(60000)
    .create();

  // Save the trigger data
  PropertiesService.getScriptProperties().setProperty(
    trigger.getUniqueId(),
    JSON.stringify({ row: row, action: val })
  );
}

function processActionTrigger(e) {
  const triggerId = e.triggerUid;
  const props = PropertiesService.getScriptProperties();
  const dataStr = props.getProperty(triggerId);

  // Delete the trigger so it doesn't run again or pile up
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getUniqueId() === triggerId) {
      ScriptApp.deleteTrigger(triggers[i]);
      break;
    }
  }

  if (!dataStr) return;
  const tData = JSON.parse(dataStr);
  props.deleteProperty(triggerId);

  const row = tData.row;
  const action = tData.action;

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Registrations');
  if (!sheet) return;

  const maxCols = Math.max(sheet.getLastColumn(), COL_WORKSHOP);
  const rowData = sheet.getRange(row, 1, 1, maxCols).getValues()[0];
  const regId = rowData[0];
  const name = rowData[2];
  const email = rowData[5];
  const category = rowData[6];
  const amount = rowData[9];
  const paymentId = rowData[12];
  const savedQrUrl = rowData[14];
  const qrFileId = rowData[18]; // Stored temporarily in column S on creation
  const workshopName = String(rowData[COL_WORKSHOP - 1] || '');

  if (action === 'send') {
    try {
      sendConfirmationEmail(regId, {
        name: name,
        category: category,
        amount: amount,
        paymentId: paymentId,
        email: email,
        workshop: workshopName
      }, savedQrUrl, qrFileId);

      sheet.getRange(row, 19).setValue('Success ' + new Date().toISOString());
    } catch (err) {
      sheet.getRange(row, 19).setValue('Failed: ' + err.toString() + ' ' + new Date().toISOString());
    }
  } else if (action === 'reject') {
    try {
      // Delete QR code file from Google Drive
      if (qrFileId) {
        try {
          DriveApp.getFileById(qrFileId).setTrashed(true);
        } catch (driveErr) {
          console.error("Could not delete QR file: " + driveErr);
        }
      }

      // Clear the registration ID and status
      sheet.getRange(row, 1).setValue(''); // Clear Reg ID
      sheet.getRange(row, 15).setValue(''); // Clear QR URL
      sheet.getRange(row, 18).setValue(''); // Clear Action
      sheet.getRange(row, 19).setValue('Rejected & Deleted ' + new Date().toISOString());
    } catch (err) {
      sheet.getRange(row, 19).setValue('Reject Failed: ' + err.toString());
    }
  }
}

// ============================================================
// SEND CONFIRMATION EMAIL (Modified for manual trigger)
// ============================================================

function sendConfirmationEmail(regId, data, savedQrUrl, qrFileId) {
  const subject = `Registration Confirmed - 45th WB PEDICON 2026 [${regId}]`;

  var inlineBlob = null, attachBlob = null, hasQr = false;

  if (qrFileId) {
    try {
      var qrBlob = DriveApp.getFileById(qrFileId).getBlob();
      inlineBlob = qrBlob.copyBlob().setName('qrCode.png');
      attachBlob = qrBlob.copyBlob().setName('WBP26_QR_' + regId + '.png');
      hasQr = true;
    } catch (e) { console.log('QR blob fetch failed: ' + e.toString()); }
  }

  const plainBody = `Dear ${data.name || 'Participant'},

Thank you for registering for the 45th WB PEDICON 2026.

Your Registration Details:
─────────────────────────────────
Registration ID : ${regId}
Category        : ${data.category || ''}
${data.workshop ? 'Workshop        : ' + data.workshop + '\n' : ''}Amount Paid     : ₹${data.amount || 0}
Payment ID      : ${data.paymentId || 'N/A'}
─────────────────────────────────

QR Code: ${savedQrUrl || 'N/A'}

${hasQr ? 'Please present the attached QR code at the venue.\n\n' : ''}Event Details:
Dates : 19–20 December 2026 (Saturday & Sunday)
Venue : The Park Hotel, Kolkata

Regards,
Organizing Committee
45th WB PEDICON 2026
`;

  var htmlBody = plainBody.replace(/\n/g, '<br>');
  if (hasQr) {
    htmlBody += '<br><br><b>Your Event QR Code:</b><br>' +
      '<img src="cid:qrCode" alt="Event QR Code" style="width:200px;height:200px;border:1px solid #ccc;"/>' +
      '<br><small>QR code also attached.</small>';
  }

  const emailOptions = {
    to: data.email,
    name: EMAIL_FROM_NAME,
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody
  };

  if (hasQr) {
    emailOptions.inlineImages = { qrCode: inlineBlob };
    emailOptions.attachments = [attachBlob];
  }

  if (EMAIL_CC && EMAIL_CC.toString().trim().length > 0) {
    emailOptions.cc = EMAIL_CC;
  }

  MailApp.sendEmail(emailOptions);
}


// ============================================================
// SEND FAILURE EMAIL
// ============================================================
function sendFailureEmail(error, rawData) {
  try {
    MailApp.sendEmail({
      to: FAILURE_EMAIL,
      cc: EMAIL_CC,
      name: EMAIL_FROM_NAME,
      subject: '[45th WB PEDICON 2026] Registration Error Alert',
      body: 'Error: ' + error.toString() + '\n\nRaw Data (truncated):\n' + String(rawData).substring(0, 3000)
    });
  } catch (e) { console.log('Failure email also failed: ' + e.toString()); }
}


// ============================================================
// UTILITY — JSON RESPONSE
// ============================================================

function createJsonResponse(data) {

  return ContentService

    .createTextOutput(
      JSON.stringify(data)
    )

    .setMimeType(
      ContentService.MimeType.JSON
    );
}


// ============================================================
// GET REQUEST / DEPLOYMENT CHECK
// ============================================================

function doGet() {

  return ContentService

    .createTextOutput(
      '45th WB PEDICON API is active.'
    );
}