const express = require('express');
require('dotenv').config()
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 9000;
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const decoded = Buffer.from(process.env.FB_SERVICE_KEY,'base64').toString('utf8');
const serviceAccount = JSON.parse(decoded)
const stripe = require('stripe')(process.env.STRIPE_SECRET);


initializeApp({
  credential: cert(serviceAccount)
})

app.use(cors())
app.use(express.json())

const client = new MongoClient(`mongodb+srv://${process.env.USER}:${process.env.PASSWORD}@cluster0.fuph8ia.mongodb.net/?appName=Cluster0`);


app.get('/', (req, res) => {
  res.send('Hello World!');
});

const verifyFirebaseToken = async ( req, res, next ) => {
    const authorization = req.headers.authorization;
    
    if(!authorization || !authorization.startsWith('Bearer ')){
      return res.status(401).send({message: "unauthorized access"})
    }

    try{
      const token = authorization.split(' ')[1];
      const decoded = await getAuth().verifyIdToken(token);
      console.log("Inside token", decoded);
      req.token_email = decoded.email;
      next();
    }
    catch(error){
      return res.status(401).send({message: "unauthorized access", error})
    }
}


async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");

    const myDB = client.db(`${process.env.USER}`);
    const bookCollection = myDB.collection("books");
    const userCollection = myDB.collection("users");
    const parcelCollection = myDB.collection("orders");
    const paymentCollection = myDB.collection("payments");
    const customerOrderCollection = myDB.collection("clientOrders")

  //VERIFY ADMIN
  const verifyAdmin = async (req,res,next) => {
  const email = req.token_email;
  const query = { email };
  const user = await userCollection.findOne(query);

  if (!user || user.role !== 'admin') {
      return res.status(403).send({ message: 'forbidden access' });
  }

  next()
}

//VERIFY LIBRARIAN
const verifyLibrarian = async (req,res,next) => {
  const email = req.token_email;
  const query = {email};
  const user = await userCollection.findOne(query)

  if(!user || user.role === "user"){
    return res.status(403).send({message: 'forbidden access'})
  }

  next()
}

const verifyUser = async(req,res,next) => {
    const email = req.token_email;
    const query = {email};
    const user = await userCollection.findOne(query)

    if(!user || user.role !== "user"){
        return res.status(403).send({message: 'forbidden access'})
    }

  next()
}

    // ADD USER
    app.post('/users', async(req,res)=>{
      const newUser = req.body;
      newUser.role = 'user';
      newUser.createdAt = new Date();

      const email = newUser.email;
      const userExists = await userCollection.findOne({email})

      if(userExists){
        return res.send({message: "User already exists", insertedId: null})
      }

      const result = await userCollection.insertOne(newUser);
      res.send(result);
    })

    //FIND ALL USERS
    app.get('/users', verifyFirebaseToken, verifyAdmin, async(req,res) => {
      const searchText = req.query.search;
      const query = {}

      if(searchText){
        query.$or = [
          {name: {$regex: searchText, $options: 'i'}},
          {email: {$regex: searchText, $options: 'i'}}
        ]
      }
      
      const result = await userCollection.find(query).sort({createdAt: -1}).toArray();
      res.send(result);
    })

    //FIND ONE USER
    app.get('/users/:id', async(req,res) => {
      const id = req.params.id;
      const query = { _id : new ObjectId(id) };
      const result = await userCollection.findOne(query);
      res.send(result)
    })

    //FIND USER BY EMAIL
    app.get('/users/email/:email', async(req, res) => {
        const email = req.params.email;
        const query = { email: email };
        const result = await userCollection.findOne(query);
        res.send(result);
    });

    //UPDATE USER
    app.patch('/users/:id', async(req,res) => {
        const id = req.params.id;
        const updatedUser = req.body;
        const query = { _id : new ObjectId(id) };
        const update = {
          $set: {
            name: updatedUser.name,
            photo: updatedUser.photo
          }
        }
        const result = await userCollection.updateOne(query,update)
        res.send(result)
    })

    // ADD BOOK
    app.post('/books', verifyFirebaseToken, verifyLibrarian, async(req,res)=>{
      console.log("Headers in the post: ", req.headers)
      const newBook = req.body;
      newBook.publishedAt = new Date()
      newBook.status = "published"
      const result = await bookCollection.insertOne(newBook);
      res.send(result); 
    })

    //USER ROLE
    app.get('/users/:email/role', async(req,res) => {
      const email = req.params.email
      const query = {email}
      const user = await userCollection.findOne(query)
      res.send({role: user?.role || 'user'})
    })

    //Give Role
    app.patch('/users/:id/role', verifyFirebaseToken, verifyAdmin, async(req, res) => {
      const id = req.params.id;
      const roleInfo = req.body;
      const query = { _id: new ObjectId(id) }
      const updatedDoc = {
          $set: {
              role: roleInfo.role
          }
      }
      const result = await userCollection.updateOne(query, updatedDoc)
        res.send(result);
      })

    //FIND BOOKS
    app.get('/books', verifyFirebaseToken, verifyLibrarian, async(req,res) => {
      const {email,search} = req.query;
      const query = {};

      if(email){
        query.email = email
        if(email !== req.token_email){
          return res.status(403).send("Forbidden access")
        }
      }

      if(search){
          query.$or = [
          {bookName: {$regex: search, $options: 'i'}},
          {authorName: {$regex: search, $options: 'i'}}
        ]
      }

      const result = await bookCollection.find(query).toArray();
      res.send(result);
    })

    //ALL BOOKS DISPLAY TO CLIENT
    app.get('/books/public', async(req,res) => {
      const searchText = req.query.search;
      const query = {};

      if(searchText){
          query.$or = [
            {bookName: {$regex: searchText, $options: 'i'}},
            {authorName: {$regex: searchText, $options: 'i'}}
        ]
      }

      const result = await bookCollection.find(query).toArray();
      res.send(result)
    })

    //ADMIN BOOKS
    app.get('/books/admin', verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const searchText = req.query.search;
      const query = {}

      if(searchText){
        query.$or = [
          {bookName: {$regex: searchText, $options: 'i'}},
          {authorName: {$regex: searchText, $options: 'i'}}
        ]
      }

      const result = await bookCollection.find(query).toArray();
      res.send(result)
    })

    //DELETE BOOKS
    app.delete('/books/:id', verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };

      const result = await bookCollection.deleteOne(query);
      res.send(result);
    })

    //UNPUBLISH BOOKS
    app.patch('/books/:id/unpublish', verifyFirebaseToken, verifyLibrarian, async(req,res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const update = {
        $set: {
          status: "unpublished"
        }
      };
      const result = await bookCollection.updateOne(query,update);
      res.send(result)
    })

    //PUBLISH BOOKS
    app.patch('/books/:id/publish', verifyFirebaseToken, verifyLibrarian, async(req,res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const update = {
        $set: {
          status: "published"
        }
      };
      const result = await bookCollection.updateOne(query,update);
      res.send(result)
    })

    //FIND BOOKS FOR HOME PAGE
    app.get('/books/home', async(req,res)=>{
      const books = await bookCollection.find({status: 'published'}).sort({publishedAt: -1}).limit(6).toArray();
      res.send(books);
    })

    //FIND ONE BOOK
    app.get('/books/:id', async(req,res) => {
      const id = req.params.id
      const query = { _id: new ObjectId(id) };
      const result = await bookCollection.findOne(query);
      res.send(result);
    })

    //ADD ORDERS
    app.post('/orders', verifyFirebaseToken, verifyUser, async(req,res) => {
      const order = req.body;
      order.createdAt = new Date();
      order.status = 'unpaid';
      order.deliveryStatus = 'pending';

      const doc = await parcelCollection.insertOne(order)
      res.send(doc)
    })

    //FIND ORDERS
    app.get('/orders', verifyFirebaseToken, verifyUser, async(req,res) => {
      const {customerEmail} = req.query;
      const query = {}

      if(customerEmail){
        query.customerEmail = customerEmail
        if(customerEmail !== req.token_email){
          return res.status(403).send("Forbidden Access")
        }
      }

      const result = await parcelCollection.find(query).toArray()
      res.send(result)
    })

    //FIND ONE ORDER
    app.get('/orders/:id', verifyFirebaseToken, verifyUser, async(req,res)=>{
      const id = req.params.id
      const query = {_id: new ObjectId(id)}
      const result = await parcelCollection.findOne(query)
      res.send(result)
    })

    const orderUpdate = async(transactionId,deliveryStatus) => {
        const query = await parcelCollection.findOne({
          transactionId: transactionId
        })
        const update = {
          $set: {
            deliveryStatus: deliveryStatus
          }
        }
        const result = await parcelCollection.updateOne(query,update)
        return result
    }

    //DELETE ORDER
    app.delete('/orders/:id', verifyFirebaseToken, verifyUser, async(req,res)=>{
      const id = req.params.id
      const query = {_id: new ObjectId(id)}
      const result = await parcelCollection.deleteOne(query)
      res.send(result)
    })

    // EDIT BOOKS
    app.patch('/books/:id', verifyFirebaseToken, verifyLibrarian, async(req,res) => {
      const book = req.body;
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const update = {
        $set: {
          bookName: book.bookName,
          authorName: book.authorName,
          bookImage: book.bookImage,
          bookCategory: book.bookCategory,
          bookPrice: book.bookPrice,
          bookDescription: book.bookDescription
        }
      };

      const result = await bookCollection.updateOne(query,update);
      res.send(result)
    })

    //CLIENT ORDERS
    app.get('/clientOrders', verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const result = await customerOrderCollection.find().toArray()
      res.send(result)
    })

    //ONE CLIENT ORDER
    app.get('/clientOrders/:id', verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const id = req.params.id
      const query = {_id: new ObjectId(id)}
      const result = await customerOrderCollection.findOne(query)
      res.send(result)
    })

    app.delete('/clientOrders/:id',verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const id = req.params.id;
      const query = {_id: new ObjectId(id)};
      const result = await customerOrderCollection.deleteOne(query);
      res.send(result);
    })

    //DELIVER CLIENT ORDER
    app.patch('/clientOrders/:id', verifyFirebaseToken, verifyAdmin, async(req,res)=>{
      const id = req.params.id
      const order = req.body;
      const query = {_id: new ObjectId(id)};
      const update = {
        $set: {
          deliveryStatus: 'delivered'
        }
      }
      const result = await customerOrderCollection.updateOne(query,update)
      orderUpdate(order.transactionId, 'delivered')
      res.send(result)
      console.log(result)
    })

//USER DASHBOARD STATS
app.get('/delivery-stats/user', verifyFirebaseToken, verifyUser, async (req, res) => {
  const DELIVERY_STATUSES = ['pending', 'delivered', 'paid', 'unpaid'];
  const customerEmail = req.query.customerEmail;
  const query = {};

  if (customerEmail) {
    query.customerEmail = customerEmail;
    if (customerEmail !== req.token_email) {
      return res.status(403).send({ message: "Forbidden Access" });
    }
  }

  const pipeline = [];

  if (Object.keys(query).length > 0) {
    pipeline.push({ $match: query });
  }

  pipeline.push({
    $group: {
      _id: {
        deliveryStatus: '$deliveryStatus',
        status: '$status'
      },
      count: { $sum: 1 }
    }
  });

  const rawResult = await parcelCollection.aggregate(pipeline).toArray();
  const countByStatus = new Map();

  for (const item of rawResult) {
    const { deliveryStatus, status } = item._id;

    if (deliveryStatus) {
      countByStatus.set(deliveryStatus, (countByStatus.get(deliveryStatus) ?? 0) + item.count);
    }

    if (status) {
      countByStatus.set(status, (countByStatus.get(status) ?? 0) + item.count);
    }
  }

  const result = DELIVERY_STATUSES.map(status => ({
    _id: status,
    count: countByStatus.get(status) ?? 0
  }));

  res.send(result);
});

//LIBRARIAN DASHBOARD STATS
app.get('/delivery-stats/librarian', verifyFirebaseToken, verifyLibrarian, async (req,res) => {
    const DELIVERY_STATUSES = ['published','unpublished'];

    const pipeline = [
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ];

    const rawResult = await bookCollection.aggregate(pipeline).toArray();

      const countByStatus = new Map(rawResult.map(item => [item._id, item.count]));

      const result = DELIVERY_STATUSES.map(status => ({
          _id: status,
          count: countByStatus.get(status) ?? 0
  }));

      res.send(result);
})

//ADMIN DASHBOARD STATS
app.get('/delivery-stats/admin', verifyFirebaseToken, verifyAdmin, async (req, res) => {
  const DELIVERY_STATUSES = ['pending','delivered'];

  const pipeline = [
    {
      $group: {
        _id: '$deliveryStatus',
        count: { $sum: 1 }
      }
    }
  ];

  const rawResult = await customerOrderCollection.aggregate(pipeline).toArray();
  const countByStatus = new Map(rawResult.map(item => [item._id, item.count]));

  const result = DELIVERY_STATUSES.map(status => ({
    _id: status,
    count: countByStatus.get(status) ?? 0
  }));

  res.send(result);
});

    //PAYMENT RELATED APIS
    app.post('/create-checkout-session', async(req,res)=>{
      const paymentInfo = req.body
      const amount = parseInt(paymentInfo.price) * 100

      const session = await stripe.checkout.sessions.create({
        line_items: [{
        price_data: {
          currency: 'USD',
          unit_amount: amount,
          product_data: {
            name: paymentInfo.name
          }
        },
        quantity: 1,
      },],
        mode: 'payment',
        metadata: {
          orderId: paymentInfo.bookId,
          customerName: paymentInfo.customerName,
          orderName: paymentInfo.name
        },
        customer_email: paymentInfo.customerEmail,
        success_url: `${process.env.SITE_DOMAIN}/dashboard/payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.SITE_DOMAIN}/dashboard/payment-cancel?success=true`,
      })

      console.log(session)
      res.send({url: session.url})
    })

  app.patch('/payment-success', async (req, res) => {
        try {
          const sessionId = req.query.session_id;
          if (!sessionId) {
            return res.status(400).send({ success: false, message: "session_id is required" });
        }

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status !== "paid") {
      return res.send({ success: false, message: "Payment not completed" });
    }

    const transactionId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent.id || session.id;

    const orderId = session.metadata.orderId;

    const paymentDoc = {
      amount: session.amount_total / 100,
      currency: session.currency,
      customerEmail: session.customer_email || session.customer_details?.email,
      customerName: session.metadata?.customerName,
      parcelId: orderId,
      orderName: session.metadata?.orderName,
      sessionId: session.id,
      transactionId,
      paymentStatus: session.payment_status,
      paidAt: new Date().toLocaleString("en-US", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
    };

    // Atomic insert-if-not-exists using upsert + $setOnInsert
    const upsertResult = await paymentCollection.updateOne(
      { transactionId },
      { $setOnInsert: paymentDoc },
      { upsert: true }
    );

    if (upsertResult.upsertedCount === 0) {
      return res.send({ success: true, duplicate: true, message: "already exists", transactionId });
    }

    let parcelResult = null;
    let orderResult = null;
if (orderId) {
  const orderDoc = {
    customerName: session.metadata?.customerName,
    orderName: session.metadata?.orderName,
    customerEmail: session.customer_email || session.customer_details?.email,
    parcelId: orderId,
    transactionId,
    createdAt: new Date(),
    deliveryStatus: "pending",
  };

  orderResult = await customerOrderCollection.updateOne(
    { transactionId },
    { $setOnInsert: orderDoc },
    { upsert: true }
  );

  parcelResult = await parcelCollection.updateOne(
    { _id: new ObjectId(orderId), status: { $ne: "paid" } },
    { $set: { status: "paid", transactionId, deliveryStatus: "pending" } }
  );
}

    return res.send({
      success: true,
      modifyParcel: parcelResult,
      paymentInfo: paymentDoc,
      transactionId,
    });
  } catch (error) {
    // Handle race condition if unique index triggers duplicate key error
    if (error.code === 11000) {
      return res.send({ success: true, duplicate: true, message: "already exists" });
    }
    console.error("Payment success error:", error);
    return res.status(500).send({ success: false, message: "Internal server error" });
  }
});

    app.get('/payment-history', verifyFirebaseToken, verifyUser, async(req,res) => {
      const {customerEmail} = req.query;
      const query = {}

      if(customerEmail){
        query.customerEmail = customerEmail;
        if(customerEmail !== req.token_email){
          return res.status(403).send("Access Forbidden");
        }
      }

      const result = await paymentCollection.find(query).toArray();
      res.send(result);
    })

    app.get('/payment-history/:id', verifyFirebaseToken, verifyUser, async(req,res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id)}
      const result = await paymentCollection.findOne(query)
      res.send(result)
    })

    app.delete('/payment-history/:id', verifyFirebaseToken, verifyUser, async(req,res)=>{
      const id = req.params.id;
      const query = { _id: new ObjectId(id)}
      const result = await paymentCollection.deleteOne(query)
      res.send(result)
    })

    return client;
  } catch (err) {
    console.dir(err);
  }
}

connectToMongoDB()

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});