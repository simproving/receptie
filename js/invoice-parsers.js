// Avon "Cod. art." is plain numeric (598225, 2346841); older invoices used the 5982-25 format
const AVON_COD_PATTERN = String.raw`(\d{4}-\d{1,2}|\d{5,7})`;
// Nr. crt. | Cod. art. | Cant. | Denumirea produselor | Pret unitar (cu TVA) | Valoare (cu TVA)
// The trailing columns (Reducere, Valoare fara TVA, TVA) are not imported
const AVON_PRODUS_PATTERN = new RegExp(
    `^\\s*(\\d{1,3})\\s+${AVON_COD_PATTERN}\\s+(-?\\d{1,3})\\s+(.+?)\\s+(-?\\d{1,3}\\.\\d{1,2})\\s+(-?\\d{1,5}\\.\\d{1,2})`
);
// Same row without the price columns (extra products appended to the invoice)
const AVON_PRODUS_FARA_PRET_PATTERN = new RegExp(
    `^\\s*(\\d{1,3})\\s+${AVON_COD_PATTERN}\\s+(-?\\d{1,3})\\s+(.+)`
);

// Invoice parsing functionality for different suppliers
const InvoiceParsers = {
    
    parseAndUpdateTable: function() {
        const text = document.getElementById('bulkInput').value;
        const statusElement = document.getElementById('processingStatus');
        
        // Hide the "Trimite la inventar" button when starting new processing
        document.getElementById('sendToInventory').style.display = 'none';
        currentAvonProducts = null;
        
        // Hide the quantity updates message from previous processing
        document.getElementById('quantityUpdatesMessage').style.display = 'none';
        
        if (!text.trim()) {
            statusElement.textContent = 'Nu a fost introdus text pentru procesare.';
            statusElement.className = 'text-danger';
            return;
        }
        
        statusElement.textContent = 'Procesare...';
        statusElement.className = 'text-info';
        
        // Clear invoice fields before processing
        document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = '';
        document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = '';
        
        // Use setTimeout to allow the UI to update before heavy processing
        setTimeout(async () => {
            try {
                var lines = text.split('\n');
                
                // Clear existing rows except the empty row and total row
                const rows = document.querySelectorAll('#itemsTable tr:not(.total-row):not(#emptyRow)');
                rows.forEach(row => row.remove());
                
                // Check which supplier is selected
                const isAvon = document.getElementById('avonSupplier').checked;
                const isOutlet = document.getElementById('outletSupplier').checked;
                const isArgint = document.getElementById('argintSupplier').checked;
                const isCosmetic = document.getElementById('cosmeticSupplier').checked;
                const isTable = document.getElementById('tableSupplier').checked;
                const isAur = document.getElementById('aurSupplier').checked;
                const isSpv = document.getElementById('spvSupplier').checked;
                const isPalet = document.getElementById('paletSupplier').checked;
                
                let supplierName = '';
                if (isAvon) {
                    supplierName = 'Avon';
                    this.parseAvonInvoice(lines.filter(line => line.trim() !== ''));
                } else if (isOutlet) {
                    supplierName = 'Outlet';
                    this.parseOutletInvoice(lines.filter(line => line.trim() !== ''));
                } else if (isArgint) {
                    supplierName = 'Argint';
                    this.parseArgintInvoice(lines.filter(line => line.trim() !== ''));
                } else if (isCosmetic) {
                    supplierName = 'Cosmetic';
                    this.parseCosmeticInvoice(lines.map(line => 
                        line.trim().includes('Adăugat cu cost') ? '' : line
                    ));
                } else if (isTable) {
                    supplierName = 'Table';
                    this.parseTableInvoice(lines.filter(line => line.trim() !== ''));
                } else if (isAur) {
                    supplierName = '';
                    this.parseAurInvoice(lines.filter(line => line.trim() !== ''));
                } else if (isSpv) {
                    supplierName = 'SPV';
                    this.parseSpvInvoice(lines);
                } else if (isPalet) {
                    supplierName = 'Palet';
                    this.parsePaletInvoice(lines.filter(line => line.trim() !== ''));
                }
                
                // Renumber rows and recalculate totals
                TableManager.renumberRows();
                TableManager.recalculateTotals();
                
                // Get the invoice number and date from the form
                const invoiceNumber = document.querySelector('.document-info tr:last-child td:nth-child(2) input').value;
                const invoiceDate = document.querySelector('.document-info tr:last-child td:nth-child(3) input').value;
                
                // Set the page title
                const title = `Receptie-${supplierName}-${invoiceDate}-${invoiceNumber}`;
                document.title = title;
                
                const productCount = document.querySelectorAll('#itemsTable tr:not(.total-row):not(#emptyRow)').length;
                
                // Save invoice data to IndexedDB
                try {
                    const saveResult = await saveInvoiceToDatabase(supplierName);
                    
                    if (saveResult.action === 'updated') {
                        statusElement.textContent = `Procesare completă: ${productCount} produse importate. Factura duplicată detectată și actualizată în baza de date.`;
                    } else if (saveResult.action === 'saved') {
                        statusElement.textContent = `Procesare completă: ${productCount} produse importate. Salvat în baza de date.`;
                    }
                } catch (dbError) {
                    console.error('Database save error:', dbError);
                    statusElement.textContent = `Procesare completă: ${productCount} produse importate. Eroare la salvarea în baza de date.`;
                }
                
                statusElement.className = 'text-success';
            } catch (error) {
                console.error('Error parsing input:', error);
                statusElement.textContent = 'Eroare la procesare. Verifică consola pentru detalii.';
                statusElement.className = 'text-danger';
            }
        }, 50);
    },

    parseAvonInvoice: function(lines) {
        console.log(`Processing Avon invoice with ${lines.length} lines`);
        
        const separatorPattern = /^-+\s+-+\s+-+\s+-+/;
        
        // Extract invoice number and date - both repeat in the header of every page
        let invoiceNumber = '';
        let invoiceDate = '';
        
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            
            // "Nr. facturii 63520274"
            const facturiiMatch = line.match(/Nr\. facturii\s+(\d+)/i);
            if (facturiiMatch && !invoiceNumber) {
                invoiceNumber = facturiiMatch[1];
                console.log(`Found invoice number: ${invoiceNumber}`);
            }
            
            // "FACTURA SERIA REP2026 nr.63520274"
            const serieMatch = line.match(/FACTURA\s+SERIA\s+\S+\s+nr\.(\d+)/i);
            if (serieMatch && !invoiceNumber) {
                invoiceNumber = serieMatch[1];
                console.log(`Found invoice number from serie: ${invoiceNumber}`);
            }
            
            // "Data (ziua, luna, anul) 05102026"
            const dataMatch = line.match(/Data\s*\(ziua\w*,\s*luna,\s*anul\)\s*(\d+)/i);
            if (dataMatch && !invoiceDate) {
                invoiceDate = dataMatch[1];
                console.log(`Found invoice date: ${invoiceDate}`);
            }
        }
        
        // Update invoice fields if found
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }
        
        // Keep track of how many products we found
        let productCount = 0;
        
        // Array to store all products before processing
        const products = [];
        
        // The invoice is printed twice ("Exemplarul albastru" and "Exemplarul rosu").
        // The second copy restarts the "Nr. crt." sequence, so that is where we stop.
        let firstCopyEnd = lines.length;
        let lastNrCrt = 0;
        
        // First pass: collect all main products (with full price info)
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const match = line.match(AVON_PRODUS_PATTERN);
            
            if (match) {
                const [nrCrtRaw, nrCrt, cod, bucati, nume, pretUnitar, pretTotal] = match;
                
                if (parseInt(nrCrtRaw, 10) <= lastNrCrt) {
                    console.log(`Copy of the invoice restarted at line ${i + 1} (Nr. crt. ${nrCrt}), ignoring the rest`);
                    firstCopyEnd = i;
                    break;
                }
                
                lastNrCrt = parseInt(nrCrtRaw, 10);
                
                products.push({
                    nume: cod.replace("-", "").trim() + " " + nume.trim(),
                    bucati: bucati,
                    pretUnitar: pretUnitar,
                    pretTotal: pretTotal
                });
                productCount++;
            }
        }
        
        // Only the first copy of the invoice is processed
        const truncatedLines = lines.slice(0, firstCopyEnd);
        
        // Second pass: look for additional quantity updates
        const allUpdateMessages = [];
        const processedProductLines = new Set(); // Track which lines we've already processed
        
        // Track which sections we've processed to avoid duplicates
        let processedSeparatorSection = false;
        let processedSemnaturile = false;
        
        for (let i = 0; i < truncatedLines.length; i++) {
            const line = truncatedLines[i];
            
            // Case 1: Check for separator line (dashed line) followed by products without prices
            if (separatorPattern.test(line) && !processedSeparatorSection) {
                console.log('Found separator line, checking for products without prices');
                
                // Look for products without prices in the next few lines
                let hasProductsAfterSeparator = false;
                let nextProductLine = -1;
                
                for (let j = i + 1; j < truncatedLines.length && j < i + 10; j++) {
                    const checkLine = truncatedLines[j];
                    
                    // Stop if we hit TAXA PROCESARE
                    if (checkLine.includes('TAXA PROCESARE')) {
                        break;
                    }
                    
                    // Skip lines that are clearly not products (like "PRODUSE CU REDUCERE")
                    if (checkLine.includes('PRODUSE CU REDUCERE') || 
                        checkLine.includes('Subtotal') || 
                        checkLine.includes('Total facturat')) {
                        continue;
                    }
                    
                    // Check if this line has a product code but no full product pattern (no prices)
                    // AND we haven't processed this line range before
                    const hasProductWithoutPrice = AVON_PRODUS_FARA_PRET_PATTERN.test(checkLine) && !AVON_PRODUS_PATTERN.test(checkLine);
                    
                    if (hasProductWithoutPrice && !processedProductLines.has(j)) {
                        hasProductsAfterSeparator = true;
                        nextProductLine = j;
                        break;
                    }
                }
                
                if (hasProductsAfterSeparator) {
                    console.log(`Found products without prices after separator starting at line ${nextProductLine}`);
                    const quantityUpdates = this.collectProductsWithoutPrices(truncatedLines, nextProductLine, 'TAXA PROCESARE');
                    
                    // Mark these lines as processed
                    for (let k = nextProductLine; k < nextProductLine + quantityUpdates.length; k++) {
                        processedProductLines.add(k);
                    }
                    
                    const updateMessages = this.processQuantityUpdates(quantityUpdates, products);
                    
                    if (updateMessages.length > 0) {
                        allUpdateMessages.push({
                            section: 'Produse după linia separatoare',
                            messages: updateMessages
                        });
                    }
                    
                    processedSeparatorSection = true;
                    productCount += quantityUpdates.filter(u => !products.find(p => p.nume.startsWith(u.cod + ' '))).length;
                } else {
                    console.log('Separator line found but no products without prices after it, skipping');
                }
            }
            
            // Case 2: Check for "Semnaturile" case - products between "Semnaturile" and "TAXA PROCESARE"
            else if (line.includes('Semnaturile') && !processedSemnaturile) {
                console.log('Found Semnaturile line, looking for products until TAXA PROCESARE');
                
                // Look ahead to see if there are actually products without prices (not just TAXA PROCESARE)
                let hasProductsAfterSemnaturile = false;
                let nextProductLine = -1;
                
                for (let j = i + 1; j < truncatedLines.length && j < i + 10; j++) {
                    const checkLine = truncatedLines[j];
                    
                    // Stop if we hit TAXA PROCESARE
                    if (checkLine.includes('TAXA PROCESARE')) {
                        break;
                    }
                    
                    // Check if this line has a product code but no full product pattern (no prices)
                    // AND we haven't processed this line range before
                    const hasProductWithoutPrice = AVON_PRODUS_FARA_PRET_PATTERN.test(checkLine) && !AVON_PRODUS_PATTERN.test(checkLine);
                    
                    if (hasProductWithoutPrice && !processedProductLines.has(j)) {
                        hasProductsAfterSemnaturile = true;
                        nextProductLine = j;
                        break;
                    }
                }
                
                if (hasProductsAfterSemnaturile) {
                    console.log(`Found products without prices after Semnaturile starting at line ${nextProductLine}`);
                    const quantityUpdates = this.collectProductsWithoutPrices(truncatedLines, nextProductLine, 'TAXA PROCESARE');
                    
                    // Mark these lines as processed
                    for (let k = nextProductLine; k < nextProductLine + quantityUpdates.length; k++) {
                        processedProductLines.add(k);
                    }
                    
                    const updateMessages = this.processQuantityUpdates(quantityUpdates, products);
                    
                    if (updateMessages.length > 0) {
                        allUpdateMessages.push({
                            section: 'Produse după Semnaturile',
                            messages: updateMessages
                        });
                    }
                    
                    processedSemnaturile = true;
                    productCount += quantityUpdates.filter(u => !products.find(p => p.nume.startsWith(u.cod + ' '))).length;
                } else {
                    console.log('Semnaturile found but no products without prices after it, skipping');
                }
            }
        }
        
        // Display all update messages
        this.displayUpdateMessages(allUpdateMessages);

        // Store products temporarily
        currentAvonProducts = {
            invoiceNumber,
            invoiceDate,
            products,
            timestamp: new Date().toISOString()
        };

        // Show the "Trimite la inventar" button
        document.getElementById('sendToInventory').style.display = 'inline-block';
        
        // Third pass: create rows
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });
        
        // Recalculate totals after all products are added and quantities updated
        TableManager.recalculateTotals();
        
        console.log(`Found ${productCount} products in Avon invoice`);
    },
    
    // Helper function to collect products without prices until a stop condition
    collectProductsWithoutPrices: function(lines, startIndex, stopText) {
        const quantityUpdates = [];
        let i = startIndex;
        
        while (i < lines.length) {
            const currentLine = lines[i];
            
            // Check if we hit the stop text
            if (currentLine.includes(stopText)) {
                console.log(`Reached ${stopText}, ending product collection`);
                break;
            }
            
            // Check if we hit "Produsul nu este disponibil" - skip this line entirely
            if (currentLine.includes('Produsul nu este disponibil')) {
                console.log('Reached "Produsul nu este disponibil", ending product collection');
                break;
            }
            
            // Check if the next line contains the stop text
            const nextLineHasStopText = (i + 1 < lines.length) && 
                                        lines[i + 1].includes('Produsul nu este disponibil');
            
            // Try to match product without price pattern
            const partialMatch = currentLine.match(AVON_PRODUS_FARA_PRET_PATTERN);
            
            if (partialMatch) {
                const [_, nrCrt, cod, bucati, nume] = partialMatch;
                
                // Skip this product if the next line contains the stop text
                if (nextLineHasStopText) {
                    console.log(`Skipping product ${cod} because next line contains stop text`);
                    break;
                }
                
                quantityUpdates.push({
                    cod: cod.replace("-", "").trim(),
                    bucati: bucati,
                    nume: nume.trim()
                });
                console.log(`Found quantity update: ${cod} - ${bucati} units`);
            } else {
                // If line doesn't match product pattern, we might be done
                break;
            }
            
            i++;
        }
        
        return quantityUpdates;
    },
    
    // Helper function to process quantity updates and return messages
    processQuantityUpdates: function(quantityUpdates, products) {
        const updateMessages = [];
        
        quantityUpdates.forEach(update => {
            // Look for existing product with this code
            const existingProduct = products.find(p => p.nume.startsWith(update.cod + ' '));
            
            if (existingProduct) {
                // Add the quantity to existing product
                const oldQuantity = parseInt(existingProduct.bucati) || 0;
                const newQuantity = parseInt(update.bucati) || 0;
                const finalQuantity = oldQuantity + newQuantity;
                existingProduct.bucati = finalQuantity.toString();
                
                // Recalculate total price if unit price exists
                if (existingProduct.pretUnitar && existingProduct.pretUnitar !== '') {
                    const unitPrice = parseFloat(existingProduct.pretUnitar) || 0;
                    existingProduct.pretTotal = (finalQuantity * unitPrice).toFixed(2);
                }
                
                console.log(`Added quantity for ${update.cod}: ${oldQuantity} + ${newQuantity} = ${existingProduct.bucati}`);
                updateMessages.push(`${update.cod}: ${oldQuantity} + ${newQuantity} = ${existingProduct.bucati} bucăți`);
            } else {
                // Add as new product without price
                products.push({
                    nume: update.cod + " " + update.nume,
                    bucati: update.bucati,
                    pretUnitar: '',
                    pretTotal: ''
                });
                console.log(`Added new product without price: ${update.cod} ${update.nume}`);
                updateMessages.push(`${update.cod}: Produs nou adăugat cu ${update.bucati} bucăți (fără preț)`);
            }
        });
        
        return updateMessages;
    },
    
    // Helper function to display update messages
    displayUpdateMessages: function(allUpdateMessages) {
        if (allUpdateMessages.length > 0) {
            const messageDiv = document.getElementById('quantityUpdatesMessage');
            const contentDiv = document.getElementById('quantityUpdatesContent');
            
            let htmlContent = '';
            allUpdateMessages.forEach((section, index) => {
                if (index > 0) {
                    htmlContent += '<hr style="margin: 10px 0;">';
                }
                htmlContent += `<strong>${section.section}:</strong><br>`;
                htmlContent += section.messages.map(msg => `<div style="margin: 5px 0;">${msg}</div>`).join('');
            });
            
            contentDiv.innerHTML = htmlContent;
            messageDiv.style.display = 'block';
        } else {
            // Hide the message div if no updates
            document.getElementById('quantityUpdatesMessage').style.display = 'none';
        }
    },
    
    parseOutletInvoice: function(lines) {
        console.log(`Processing Outlet invoice with ${lines.length} lines`);

        // Extract invoice number and date from first two lines
        let invoiceNumber = '';
        let invoiceDate = '';
        
        // For Outlet, invoice number is in line 1
        if (lines.length > 0) {
            // Extract numeric part that usually follows FACTURA REF51060
            const line1 = lines[0];
            const invoiceMatch = line1.match(/FACTURA (REF\d+)/i);
            if (invoiceMatch && invoiceMatch[1]) {
                invoiceNumber = invoiceMatch[1];
                console.log(`Found invoice number: ${invoiceNumber}`);
            }
        }
        
        // For Outlet, date is in line 2
        if (lines.length > 1) {
            const line2 = lines[1];
            // Look for date pattern in various formats
            const dateMatch = line2.match(/(\d{1,2}[\/\.\-]\d{1,2}[\/\.\-]\d{2,4})/);
            if (dateMatch && dateMatch[1]) {
                invoiceDate = dateMatch[1];
                console.log(`Found invoice date: ${invoiceDate}`);
            }
        }
        
        // Update invoice fields if found
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }

        // print the processed lines
        console.log("Lines: \n");
        console.log(lines);
        
        // Keep track of how many products we found
        let productCount = 0;
        
        // Join all lines with spaces and process the combined text
        var combinedText = lines.join(' ');

        // we just replace all whitespace with one space
        combinedText.replace(/\s+/g, ' ').trim();
        console.log("Normalized text: " + combinedText);

        // For Outlet, we use a different pattern that matches their invoice format
        const produsPattern = /\d{1,3} (\(.*?)(pcs|buc)\s(\d+)\s(\d+\.\d+)\s/g;
        const matches = combinedText.matchAll(produsPattern);
        
        for (const match of matches) {
            // Skip lines that likely aren't products (too short product name)
            const [_, nume, b, bucati, pretUnitar] = match;
            if (nume.trim().length > 3) {
                TableManager.addProductRow(nume.trim(), bucati, pretUnitar);
                productCount++;
            }
        }
        
        console.log(`Found ${productCount} products in Outlet invoice`);
    },
    
    parseArgintInvoice: function(lines) {
        console.log(`Processing Argint invoice with ${lines.length} lines`);
        
        // Extract invoice number and date
        let invoiceNumber = '';
        let invoiceDate = '';
        
        // search until we find Data: 28/03/2025
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes("Data:")) {
                invoiceDate = lines[i];
                // match the date format \d{1,2}\/\d{1,2}\/\d{2,4}
                invoiceDate = invoiceDate.match(/Data: (\d{1,2}\/\d{1,2}\/\d{2,4})/)[1];
                break;
            }
        }

        // search until we find Telefon:Nr: 2584        
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes("Telefon:Nr:")) {
                // regex Telefon:Nr: \d{4}
                invoiceNumber = lines[i].match(/Telefon:Nr: (\d{4})/)[1];
                break;
            }
        }

        // Update invoice fields if found
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }
        
        // Process lines to look for product entries
        const produsPattern = /(0\d{7,9}\s.*?\s*[A-Z]+)\sbuc\s(-*\d+)\s(\d+\.\d+)/g;
        
        let productCount = 0;
        
        // Process each line for products
        lines.forEach(line => {
            const matches = line.matchAll(produsPattern);
            for (const match of matches) {
                const [_, nume, bucati, pretUnitar] = match;
                TableManager.addProductRow(nume.trim(), bucati, pretUnitar);
                productCount++;
            }
        });
        
        console.log(`Found ${productCount} products in Argint invoice`);
    },

    parseCosmeticInvoice: function(lines) {
        console.log(`Processing Cosmetic invoice with ${lines.length} lines`);

        // Extract invoice number and date from specific lines
        let invoiceNumber = '';
        let invoiceDate = '';

        // Look for invoice number and date in the lines
        // Pattern: "Numărul comenzii: 4448513014" and "Data comenzii: 19.08.2025"
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            // Look for order number pattern
            const orderNumberMatch = line.match(/Numărul comenzii:\s*(\d+)/i);
            if (orderNumberMatch && orderNumberMatch[1] && !invoiceNumber) {
                invoiceNumber = orderNumberMatch[1];
                console.log(`Found invoice number: ${invoiceNumber}`);
            }

            // Look for order date pattern
            const orderDateMatch = line.match(/Data comenzii:\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/i);
            if (orderDateMatch && orderDateMatch[1] && !invoiceDate) {
                invoiceDate = orderDateMatch[1];
                console.log(`Found invoice date: ${invoiceDate}`);
            }
        }

        // Update invoice fields if found
        console.log(`Final invoice number: "${invoiceNumber}", date: "${invoiceDate}"`);
        if (invoiceNumber) {
            const invoiceNumberField = document.querySelector('.document-info tr:last-child td:nth-child(2) input');
            if (invoiceNumberField) {
                invoiceNumberField.value = invoiceNumber;
                console.log(`Set invoice number field to: ${invoiceNumber}`);
            } else {
                console.log('Invoice number field not found');
            }
        }
        if (invoiceDate) {
            const invoiceDateField = document.querySelector('.document-info tr:last-child td:nth-child(3) input');
            if (invoiceDateField) {
                invoiceDateField.value = invoiceDate;
                console.log(`Set invoice date field to: ${invoiceDate}`);
            } else {
                console.log('Invoice date field not found');
            }
        }

        // Keep track of how many products we found
        let productCount = 0;

        // Array to store all products before processing
        const products = [];

        // Process cosmetic invoice format
        // Products are separated by empty lines, each product block contains:
        // - Product name (appears twice, potentially multi-line)
        // - 5-digit code
        // - BP value, LEI value, quantity line, etc.

        let i = 0;
        while (i < lines.length) {
            // Skip empty lines and find the start of a product block
            if (lines[i].trim() === '') {
                i++;
                continue;
            }

            // Skip header lines and registration fees
            if (lines[i].trim().startsWith('Produsele') || 
                lines[i].trim().includes('Taxă de înregistrare')) {
                i++;
                continue;
            }

            // Collect all lines until the next empty line (one product block)
            let productBlock = [];

            while (i < lines.length && lines[i].trim() !== '') {
                productBlock.push(lines[i]);
                i++;
            }

            // Process the product block if it's not empty
            if (productBlock.length > 0) {
                // Join all lines in the block to process as one string
                const blockText = productBlock.join(' ');

                // Find the 5-digit code that signals the end of the product name
                const codeMatch = blockText.match(/(\d{5})/);
                if (codeMatch) {
                    const codeIndex = blockText.indexOf(codeMatch[1]);

                    // Extract text from start until the 5-digit code
                    const textUntilCode = blockText.substring(0, codeIndex).trim();

                    // Since the product name appears twice, take the first half
                    const words = textUntilCode.split(/\s+/);
                    const halfLength = Math.ceil(words.length / 2);
                    const productName = words.slice(0, halfLength).join(' ').trim();

                    // Extract quantity using regex
                    const quantityMatch = blockText.match(/Cantitate:\s*(\d+)/);
                    const quantity = quantityMatch ? quantityMatch[1] : '';

                    // Only add product if we found a valid product name and quantity (skip if quantity is 0)
                    if (productName && quantity && quantity !== '0') {
                        products.push({
                            nume: productName,
                            bucati: quantity,
                            pretUnitar: '', // leave empty as requested
                            pretTotal: ''   // leave empty as requested
                        });
                        productCount++;
                    }
                }
            }
        }

        // Second pass: create rows
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });

        console.log(`Found ${productCount} products in Cosmetic invoice`);
    },

    parseTableInvoice: function(lines) {
        console.log(`Processing Table invoice with ${lines.length} lines`);
        
        // For table format, we don't extract invoice number and date from the data
        // User can manually enter them if needed
        
        let productCount = 0;
        const products = [];
        
        // Process each line as a space-separated row
        lines.forEach(line => {
            const trimmedLine = line.trim();
            if (!trimmedLine) return;
            
            // Split by spaces but handle multiple spaces
            const parts = trimmedLine.split(/\s+/);
            
            // Expected format: ProductName Size Quantity Supplier [prices...]
            // We need at least 4 parts for a valid row (name, size, quantity, supplier)
            if (parts.length >= 4) {
                // Find where the product name ends by looking for size patterns
                // Size is typically numeric (38, 40, 42) or letter (S, M, L, XL)
                let sizeIndex = -1;
                
                for (let i = 0; i < parts.length - 3; i++) {
                    const part = parts[i];
                    // Check if this looks like a size (number or common size letters)
                    if (/^\d+$/.test(part) || /^(XS|S|M|L|XL|XXL)$/i.test(part)) {
                        sizeIndex = i;
                        break;
                    }
                }
                
                // If we couldn't find a clear size pattern, assume first part is name and second is size
                if (sizeIndex === -1) {
                    sizeIndex = 1;
                }
                
                // Extract product name (everything up to size)
                const productName = parts.slice(0, sizeIndex).join(' ');
                
                // Extract other fields
                const size = parts[sizeIndex] || '';
                const quantity = parts[sizeIndex + 1] || '';
                const supplier = parts[sizeIndex + 2] || '';
                
                // Create full product name with size and supplier
                const fullProductName = `${productName} ${size} - ${supplier}`;
                
                if (productName && quantity) {
                    products.push({
                        nume: fullProductName,
                        bucati: quantity,
                        pretUnitar: '', // Leave empty for manual input
                        pretTotal: ''   // Leave empty for manual input
                    });
                    productCount++;
                }
            }
        });
        
        // Create rows for all products
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });
        
        console.log(`Found ${productCount} products in Table format`);
    },

    parseSpvInvoice: function(lines) {
        console.log(`Processing SPV invoice with ${lines.length} lines`);

        let invoiceNumber = '';
        let invoiceDate = '';
        let productCount = 0;
        const products = [];

        // Extract invoice number and date from the header lines
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            // "Factura KA51369" — number directly attached to KA (no space)
            const invoiceMatch = line.match(/^Factura KA(\d+)/i);
            if (invoiceMatch && !invoiceNumber) {
                invoiceNumber = invoiceMatch[1];
                console.log(`Found invoice number: ${invoiceNumber}`);
            }

            // "Data emiterii: 05.08.2026"
            const dateMatch = line.match(/Data emiterii:\s*(\d{1,2}\.\d{1,2}\.\d{4})/i);
            if (dateMatch && !invoiceDate) {
                invoiceDate = dateMatch[1];
                console.log(`Found invoice date: ${invoiceDate}`);
            }
        }

        // Update invoice fields
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }

        // Skip header/footer noise and join remaining content into a single string
        // so multi-line product names are collapsed properly
        const skipPatterns = [
            /^Factura KA/i,
            /^Data emiterii:/i,
            /^Termen plata:/i,
            /^Cota TVA/i,
            /^Furnizor:/i,
            /^KAI/i,
            /^Reg\. com\./i,
            /^CIF:/i,
            /^Adresa:/i,
            /^Apart/i,
            /^Email:/i,
            /^Nr\. Denumire/i,
            /^Pret unitar/i,
            /^\(RON/i,
            /^Valoare/i,
            /^TVA/i,
            /^Pagina \d+ din \d+/i,
            /^Subtotal/i,
            /^Total plata/i,
        ];

        const contentLines = lines.filter(line => {
            const trimmed = line.trim();
            if (!trimmed) return false;
            return !skipPatterns.some(pattern => pattern.test(trimmed));
        });

        // Join into one string; products span multiple lines
        const fullText = contentLines.join(' ');

        // Pattern: row-number  product-name  buc  qty  unitPrice  value  tva
        // qty and unitPrice can be negative (e.g. discount rows)
        // unitPrice may have 4 decimal places (e.g. 27.2700)
        const productPattern = /\d+\s+(.*?)\s+buc\s+(-?\d+)\s+(-?\d+[\.,]\d+)\s+(-?\d+[\.,]\d+)\s+(-?\d+[\.,]\d+)/g;

        let match;
        while ((match = productPattern.exec(fullText)) !== null) {
            const [, rawName, quantity, unitPrice, totalValue] = match;

            // Clean up the product name: collapse whitespace, strip leading row number if any
            let cleanName = rawName.replace(/\s+/g, ' ').trim();
            cleanName = cleanName.replace(/^\d+\s+/, '');

            // Remove "Marime Inel: mar. X" descriptors that leaked into the name
            cleanName = cleanName.replace(/Marime Inel:.*$/i, '').trim();
            // Strip trailing punctuation left after cleanup
            cleanName = cleanName.replace(/[-\s]+$/, '').trim();

            // Normalise decimal separator to dot
            const normUnitPrice = unitPrice.replace(',', '.');
            const normTotal = totalValue.replace(',', '.');

            products.push({
                nume: cleanName,
                bucati: quantity,
                pretUnitar: normUnitPrice,
                pretTotal: normTotal
            });

            productCount++;
            console.log(`Found SPV product: ${cleanName} — ${quantity} buc @ ${normUnitPrice} RON`);
        }

        // Create table rows
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });

        console.log(`Found ${productCount} products in SPV invoice`);
    },

    parseAurInvoice: function(lines) {
        console.log(`Processing Aur invoice with ${lines.length} lines`);
        
        let invoiceNumber = '';
        let invoiceDate = '';
        let productCount = 0;
        const products = [];
        
        // Filter out header and footer lines before processing
        const filteredLines = lines.filter(line => {
            const trimmed = line.trim();
            // Skip empty lines
            if (!trimmed) return false;
            // Skip page markers
            if (trimmed.startsWith('Pagina') && trimmed.includes('din')) return false;
            // Skip invoice header lines
            if (trimmed.startsWith('Factura KA')) return false;
            if (trimmed.startsWith('Data emiterii:')) return false;
            if (trimmed.startsWith('Furnizor:')) return false;
            if (trimmed.startsWith('KA')) return false;
            if (trimmed.startsWith('Reg. com.:')) return false;
            if (trimmed.startsWith('CIF:')) return false;
            if (trimmed.startsWith('Adresa:')) return false;
            if (trimmed.startsWith('Apart')) return false;
            // Skip table header lines
            if (trimmed.includes('Nr. Denumire produs/serviciu')) return false;
            if (trimmed.includes('(RON fara TVA)')) return false;
            if (trimmed === '(RON)') return false;
            if (trimmed === 'Valoare') return false;
            if (trimmed === 'TVA') return false;
            if (trimmed.startsWith('picking_status:')) return false;
            if (trimmed.startsWith('backorder:')) return false;
            // Skip footer lines
            if (trimmed.includes('Subtotal')) return false;
            if (trimmed.includes('Total plata')) return false;
            if (trimmed.includes('Numerar la livrare')) return false;
            if (trimmed.includes('Intocmit de:')) return false;
            if (trimmed.includes('Date privind expeditia:')) return false;
            if (trimmed.includes('Semnatura de primire:')) return false;
            if (trimmed.includes('CNP:')) return false;
            if (trimmed.includes('Numele delegatului:')) return false;
            return true;
        });
        
        // Extract invoice number and date from the original lines (before filtering)
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            
            // Look for invoice number in "Factura KA 49470" format
            const invoiceMatch = line.match(/Factura KA\s+(\d+)/);
            if (invoiceMatch && !invoiceNumber) {
                invoiceNumber = invoiceMatch[1];
                console.log(`Found invoice number: ${invoiceNumber}`);
            }
            
            // Look for date in "Data emiterii: 17.07.2026" format
            const dateMatch = line.match(/Data emiterii:\s+(\d{1,2}\.\d{1,2}\.\d{4})/);
            if (dateMatch && !invoiceDate) {
                invoiceDate = dateMatch[1];
                console.log(`Found invoice date: ${invoiceDate}`);
            }
        }
        
        // Update invoice fields if found
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }
        
        document.querySelector('.document-info tr:last-child td:nth-child(4) input').value = '';
        
        // Join filtered lines into one string to handle multi-line product descriptions
        const fullText = filteredLines.join(' ');
        
        // Pattern to match Aur invoice format:
        // Number Denomination UM Quantity UnitPrice Value VAT
        const productPattern = /\d+\s+(.*?)\s+Buc\s+(\d+)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)/g;
        
        let match;
        while ((match = productPattern.exec(fullText)) !== null) {
            const [_, productName, quantity, unitPrice, totalValue, tva] = match;
            
            // Clean up product name (remove extra spaces)
            let cleanName = productName.replace(/\s+/g, ' ').trim();
            
            // Remove any leading number (the item order number) followed by space
            cleanName = cleanName.replace(/^\d+\s+/, '');
            
            // Additional validation: skip if the product name looks like it contains header information
            // Check for common header keywords that shouldn't be in product names
            if (cleanName.includes('Factura KA') || 
                cleanName.includes('Data emiterii') ||
                cleanName.includes('Furnizor') ||
                cleanName.includes('KA') ||
                cleanName.includes('Reg. com') ||
                cleanName.includes('CIF:') ||
                cleanName.includes('Adresa:') ||
                cleanName.includes('Apart')) {
                console.log(`Skipping invalid product: ${cleanName}`);
                continue;
            }
            
            products.push({
                nume: cleanName,
                bucati: quantity,
                pretUnitar: unitPrice,
                pretTotal: totalValue
            });
            
            productCount++;
            console.log(`Found Aur product: ${cleanName} - ${quantity} buc @ ${unitPrice} RON`);
        }
        
        // Create rows for all products
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });
        
        console.log(`Found ${productCount} products in Aur invoice`);
    },

    parsePaletInvoice: function(lines) {
        console.log(`Processing Palet invoice with ${lines.length} lines`);

        let invoiceNumber = '';
        let invoiceDate = '';
        let productCount = 0;
        const products = [];

        // Normalise line endings and whitespace
        const cleanLines = lines.map(line => line.replace(/\r/g, '').trim());

        // Extract invoice number and date from the header
        // "Factura STK 4834" / "Data emiterii: 14.12.2026 TVA la incasare (21% - Normala)"
        for (const line of cleanLines) {
            if (!invoiceNumber) {
                const invoiceMatch = line.match(/^Factura\s+(?:[A-Z]{1,5}\s+)?(\d+)\s*$/i);
                if (invoiceMatch) {
                    invoiceNumber = invoiceMatch[1];
                    console.log(`Found invoice number: ${invoiceNumber}`);
                }
            }
            if (!invoiceDate) {
                const dateMatch = line.match(/Data emiterii:\s*(\d{1,2}\.\d{1,2}\.\d{4})/i);
                if (dateMatch) {
                    invoiceDate = dateMatch[1];
                    console.log(`Found invoice date: ${invoiceDate}`);
                }
            }
        }

        // Update invoice fields if found
        if (invoiceNumber) {
            document.querySelector('.document-info tr:last-child td:nth-child(2) input').value = invoiceNumber;
        }
        if (invoiceDate) {
            document.querySelector('.document-info tr:last-child td:nth-child(3) input').value = invoiceDate;
        }

        // Filter out header/footer noise; product rows keep their line structure,
        // multi-line names accumulate in a buffer until the numeric tail is found.
        const filteredLines = cleanLines.filter(line => {
            if (!line) return false;
            // Invoice header lines
            if (/^Factura\s/i.test(line)) return false;
            if (/^Data emiterii:/i.test(line)) return false;
            if (/^Furnizor:/i.test(line)) return false;
            if (/^CIF:/i.test(line)) return false;
            if (/^Reg\. com/i.test(line)) return false;
            if (/^Adresa:/i.test(line)) return false;
            if (/^Cota TVA/i.test(line)) return false;
            if (/^Termen plata/i.test(line)) return false;
            if (/^Email:/i.test(line)) return false;
            if (/^Tel/i.test(line)) return false;
            if (/^Pagina \d+ din \d+/i.test(line)) return false;
            // Column header fragments such as "(RON)", "TVA", "Valoare", "Cant."
            if (/^\(RON\)$/i.test(line)) return false;
            if (/^TVA$/i.test(line)) return false;
            if (/^Valoare$/i.test(line)) return false;
            if (/^Nr\.?$/i.test(line)) return false;
            if (/^Denumire/i.test(line)) return false;
            if (/^UM$/i.test(line)) return false;
            if (/^Cant\.?/i.test(line)) return false;
            if (/^Pret unitar/i.test(line)) return false;
            // Footer totals
            if (/^Subtotal/i.test(line)) return false;
            if (/^Total/i.test(line)) return false;
            return true;
        });

        // A product row can be a single line, or a name spread over several lines
        // whose last line carries the UM and the numeric columns:
        // UM | qty | unit price | value | TVA (unit price may use 4 decimals, e.g. 12.3967).
        // The per-row TVA column is not imported.
        const rowPattern = /^(\d{1,3})\s+(.+?)\s+(?:Buc|Per\.?)\s+(-?\d+)\s+(-?\d+(?:[.,]\d+)?)\s+(-?\d+(?:[.,]\d+)?)\s+(-?\d+(?:[.,]\d+)?)$/;
        const tailPattern = /^(?:Buc|Per\.?)\s+(-?\d+)\s+(-?\d+(?:[.,]\d+)?)\s+(-?\d+(?:[.,]\d+)?)\s+(-?\d+(?:[.,]\d+)?)$/;

        // Buffer of name lines for products whose name spans multiple lines
        let nameBuffer = [];

        const pushProduct = function(rawName, quantity, unitPrice, totalValue) {
            let cleanName = rawName.replace(/\s+/g, ' ').trim();
            // Strip the leading row number if it leaked into the name buffer
            cleanName = cleanName.replace(/^\d{1,3}\s+/, '').trim();
            const normUnitPrice = unitPrice.replace(',', '.');
            const normTotal = totalValue.replace(',', '.');
            products.push({
                nume: cleanName,
                bucati: quantity,
                pretUnitar: normUnitPrice,
                pretTotal: normTotal
            });
            productCount++;
            console.log(`Found Palet product: ${cleanName} - ${quantity} buc @ ${normUnitPrice} RON`);
        };

        for (const line of filteredLines) {
            const rowMatch = line.match(rowPattern);
            if (rowMatch) {
                // Complete product on a single line: "nr | name | UM | qty | price | value | TVA"
                pushProduct(rowMatch[2], rowMatch[3], rowMatch[4], rowMatch[5]);
                nameBuffer = [];
                continue;
            }

            const tailMatch = line.match(tailPattern);
            if (tailMatch) {
                // Numeric tail of a multi-line product; the name is what we buffered so far
                pushProduct(nameBuffer.join(' '), tailMatch[1], tailMatch[2], tailMatch[3]);
                nameBuffer = [];
                continue;
            }

            // Anything else is treated as a possible name line for the next product
            nameBuffer.push(line);
        }

        if (nameBuffer.length > 0) {
            console.log(`Unmatched trailing lines ignored: ${nameBuffer.join(' | ')}`);
        }

        // Create table rows
        products.forEach(product => {
            TableManager.addProductRow(product.nume, product.bucati, product.pretUnitar, product.pretTotal);
        });

        console.log(`Found ${productCount} products in Palet invoice`);
    }
};

// Global function for backwards compatibility with inline event handlers
function parseAndUpdateTable() {
    InvoiceParsers.parseAndUpdateTable();
}
